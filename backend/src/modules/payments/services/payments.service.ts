import { resolveDateRange, dateRangeMatch } from '../../../common/utils/date-range.util.js';
import { escapeRegex } from '../../../common/utils/regex.util.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { royaltyPolicy, validatePackageEconomics } from '../../../common/utils/royalty-policy.js';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { originalParams, queryPayment, sandboxPaymentUrl } from '../utils/vnpay-query.js';
import qs from 'qs';
import { buildPaginationMeta } from '../../../common/dto/pagination.dto.js';
import { CoinPackage, CoinPackageDocument } from '../../coin-packages/schemas/coin-package.schema.js';
import { User, UserDocument, UserRole } from '../../users/schemas/user.schema.js';
import { WalletService } from '../../wallet/services/wallet.service.js';
import { CreatePaymentDto } from '../dto/create-payment.dto.js';
import { QueryMyTransactionsDto } from '../dto/query-my-transactions.dto.js';
import { QueryTransactionsDto } from '../dto/query-transactions.dto.js';
import { TransactionStatus } from '../enums/transaction-status.enum.js';
import { Transaction, TransactionDocument } from '../schemas/transaction.schema.js';
import {
  createVnpaySignature,
  formatVnpayDate,
  sortObject,
  verifyVnpaySignature,
} from '../utils/vnpay.util.js';

@Injectable()
export class PaymentsService {
  private assertPaymentMatches(transaction: TransactionDocument, query: Record<string, any>) {
    if (query.vnp_TxnRef !== transaction.orderCode) {
      throw new BadRequestException('Mã giao dịch VNPay không khớp đơn hàng');
    }
    if (Number(query.vnp_Amount) !== transaction.amount * 100) {
      throw new BadRequestException('Số tiền VNPay không khớp đơn hàng');
    }
  }

  constructor(
    @InjectModel(Transaction.name)
    private readonly transactionModel: Model<TransactionDocument>,
    @InjectModel(CoinPackage.name)
    private readonly coinPackageModel: Model<CoinPackageDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly walletService: WalletService,
    private readonly configService: ConfigService,
  ) {}

  private isUnconfirmed(order: TransactionDocument) {
    return order.status === TransactionStatus.PENDING ||
      (order.status === TransactionStatus.FAILED && order.vnpResponseCode === 'EXPIRED');
  }

  private async applyResult(order: TransactionDocument, query: Record<string, any>) {
    if (!/^\d{2}$/.test(query.vnp_ResponseCode) ||
        (query.vnp_TmnCode && query.vnp_TmnCode !== this.configService.get('VNPAY_TMN_CODE'))) return false;
    const paid = query.vnp_ResponseCode === '00' &&
      (query.vnp_TransactionStatus === undefined || query.vnp_TransactionStatus === '00');
    if (!paid && query.vnp_TransactionStatus && query.vnp_TransactionStatus !== '02') return false;

    const updated = await this.transactionModel.db.transaction(async (session) => {
      const claimed = await this.transactionModel.findOneAndUpdate(
        {
          _id: order._id,
          $or: [
            { status: TransactionStatus.PENDING },
            { status: TransactionStatus.FAILED, vnpResponseCode: 'EXPIRED' },
          ],
        },
        { $set: {
          status: paid ? TransactionStatus.SUCCESS : TransactionStatus.FAILED,
          transactionNo: query.vnp_TransactionNo || null,
          bankCode: query.vnp_BankCode || null,
          cardType: query.vnp_CardType || null,
          payDate: query.vnp_PayDate || null,
          vnpResponseCode: paid ? '00' : query.vnp_ResponseCode === '00' ? '02' : query.vnp_ResponseCode,
        } },
        { returnDocument: 'after', session },
      ).exec();
      if (claimed && paid) {
        await this.walletService.creditFromPayment({
          userId: String(claimed.userId),
          totalCoin: claimed.totalCoin,
          orderCode: claimed.orderCode,
        }, session);
      }
      return claimed;
    });
    if (!updated) return false;
    order.status = updated.status;
    order.transactionNo = updated.transactionNo;
    order.bankCode = updated.bankCode;
    order.payDate = updated.payDate;
    order.vnpResponseCode = updated.vnpResponseCode;
    return true;
  }

  async resumePayment(userId: string, orderCode: string) {
    const filter = { orderCode, userId: new Types.ObjectId(userId) };
    const order = await this.transactionModel.findOne(filter).select('+paymentUrl').exec();
    if (!order) throw new NotFoundException('Không tìm thấy giao dịch');
    if (!this.isUnconfirmed(order)) return { state: order.status };
    const gateway = {
      merchant: this.configService.get<string>('VNPAY_TMN_CODE') || '',
      secret: this.configService.get<string>('VNPAY_HASH_SECRET') || '',
      paymentUrl: this.configService.get<string>('VNPAY_PAYMENT_URL') || sandboxPaymentUrl,
      serverIp: this.configService.get<string>('VNPAY_SERVER_IP') || '127.0.0.1',
    };
    if (!originalParams(order, gateway)) return { state: 'UNAVAILABLE' };
    if (order.expiresAt && order.expiresAt.getTime() > Date.now()) {
      return { state: 'RESUME', paymentUrl: order.paymentUrl };
    }
    const result = await queryPayment(order, gateway);
    if (result.state === 'PAID' || result.state === 'FAILED') {
      await this.applyResult(order, result.data);
    }
    // IPN có thể về trong lúc chờ QueryDR.
    const latest = await this.transactionModel.findOne(filter).exec();
    if (!latest) throw new NotFoundException('Không tìm thấy giao dịch');
    if (!this.isUnconfirmed(latest)) return { state: latest.status };
    if (result.state !== 'OPEN') return { state: result.state === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'VERIFYING' };
    if (!latest.expiresAt || latest.expiresAt.getTime() <= Date.now()) return { state: 'EXPIRED' };
    return { state: 'RESUME', paymentUrl: order.paymentUrl };
  }

  async createVnpayPayment(userId: string, dto: CreatePaymentDto, clientIp: string) {
    if (!Types.ObjectId.isValid(dto.packageId)) {
      throw new BadRequestException('ID gói nạp Xu không hợp lệ');
    }

    const pkg = await this.coinPackageModel.findById(dto.packageId).exec();
    if (!pkg) {
      throw new NotFoundException('Gói nạp Xu không tồn tại');
    }

    if (!pkg.isActive) {
      throw new BadRequestException('Gói nạp này hiện đang tạm dừng hoặc không còn hoạt động');
    }
    validatePackageEconomics(pkg.price, pkg.totalCoin, royaltyPolicy());

    const tmnCode = this.configService.get<string>('VNPAY_TMN_CODE');
    const hashSecret = this.configService.get<string>('VNPAY_HASH_SECRET');
    const vnpPaymentUrl =
      this.configService.get<string>('VNPAY_PAYMENT_URL') ||
      sandboxPaymentUrl;
    const returnUrl =
      this.configService.get<string>('VNPAY_RETURN_URL') ||
      'http://localhost:3001/api/payments/vnpay-return';

    if (!tmnCode || !hashSecret) {
      throw new BadRequestException(
        'Hệ thống chưa được cấu hình thông tin VNPay (VNPAY_TMN_CODE hoặc VNPAY_HASH_SECRET)',
      );
    }

    const orderCode = `SVN${Date.now()}${Math.floor(1000 + Math.random() * 9000)}`;

    const transaction = new this.transactionModel({
      userId: new Types.ObjectId(userId),
      packageId: pkg._id,
      orderCode,
      amount: pkg.price,
      coinAmount: pkg.coinAmount,
      bonusCoin: pkg.bonusCoin || 0,
      totalCoin: pkg.totalCoin,
      status: TransactionStatus.PENDING,
    });

    const now = new Date();
    const createDate = formatVnpayDate(now);
    const expiresAt = new Date(Math.floor(now.getTime() / 1000) * 1000 + 15 * 60 * 1000);
    const expireDate = formatVnpayDate(expiresAt);
    const orderInfo = `Thanh toan goi ${pkg.name} ma don ${orderCode}`;

    const vnp_Params: Record<string, any> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: orderCode,
      vnp_OrderInfo: orderInfo,
      vnp_OrderType: 'other',
      vnp_Amount: pkg.price * 100, // VNPay quy định số tiền nhân 100
      vnp_ReturnUrl: returnUrl,
      vnp_IpAddr: clientIp,
      vnp_CreateDate: createDate,
      vnp_ExpireDate: expireDate,
    };

    const sortedParams = sortObject(vnp_Params);
    const secureHash = createVnpaySignature(vnp_Params, hashSecret);
    sortedParams['vnp_SecureHash'] = secureHash;

    const paymentUrl = `${vnpPaymentUrl}?${qs.stringify(sortedParams, { encode: false })}`;

    transaction.paymentUrl = paymentUrl;
    transaction.expiresAt = expiresAt;
    await transaction.save();

    return {
      paymentUrl,
      orderCode,
      transactionId: transaction._id,
      amount: pkg.price,
      totalCoin: pkg.totalCoin,
      packageName: pkg.name,
    };
  }

  /**
   * Xử lý khi VNPay redirect trình duyệt người dùng về Return URL
   * Kiểm tra chữ ký và cập nhật trạng thái nếu hợp lệ để người dùng không phải chờ
   */
  async handleVnpayReturn(query: Record<string, any>) {
    const hashSecret = this.configService.get<string>('VNPAY_HASH_SECRET') || '';
    const isValidSignature = verifyVnpaySignature(query, hashSecret);

    const orderCode = query['vnp_TxnRef'];
    const transaction = orderCode
      ? await this.transactionModel.findOne({ orderCode }).populate('packageId').exec()
      : null;

    if (transaction && isValidSignature) {
      this.assertPaymentMatches(transaction, query);
      if (this.isUnconfirmed(transaction)) await this.applyResult(transaction, query);
    }

    return {
      isValidSignature,
      orderCode,
      transaction,
      vnpResponseCode: query['vnp_ResponseCode'],
      vnpTransactionNo: query['vnp_TransactionNo'],
    };
  }

  /**
   * Xử lý IPN Callback gọi ngầm trực tiếp từ máy chủ VNPay
   * Nguồn xác nhận chính thức trạng thái giao dịch
   */
  async handleVnpayIpn(query: Record<string, any>): Promise<{ RspCode: string; Message: string }> {
    const hashSecret = this.configService.get<string>('VNPAY_HASH_SECRET') || '';

    const isValidSignature = verifyVnpaySignature(query, hashSecret);
    if (!isValidSignature) {
      return { RspCode: '97', Message: 'Invalid Checksum' };
    }

    const orderCode = query['vnp_TxnRef'];
    const transaction = await this.transactionModel.findOne({ orderCode }).exec();
    if (!transaction) {
      return { RspCode: '01', Message: 'Order not found' };
    }

    const vnpAmount = Number(query['vnp_Amount']) / 100;
    if (vnpAmount !== transaction.amount) {
      return { RspCode: '04', Message: 'Invalid amount' };
    }

    if (!this.isUnconfirmed(transaction)) {
      return { RspCode: '02', Message: 'Order already confirmed' };
    }
    const confirmed = await this.applyResult(transaction, query);
    return confirmed ? { RspCode: '00', Message: 'Confirm Success' }
      : { RspCode: '99', Message: 'Check transaction status' };
  }

  private async expireLinks(scope: { userId?: Types.ObjectId; orderCode?: string }) {
    const now = new Date(Date.now());
    await this.transactionModel.updateMany({
      ...scope,
      status: TransactionStatus.PENDING,
      $or: [
        { expiresAt: { $lte: now } },
        { expiresAt: null, createdAt: { $lt: new Date(now.getTime() - 15 * 60 * 1000) } },
      ],
    }, { $set: { status: TransactionStatus.FAILED, vnpResponseCode: 'EXPIRED' } });
  }

  async getTransactionByOrderCode(
    orderCode: string,
    queryParams: Record<string, any> | undefined,
    actor: { userId: string; role: UserRole },
  ) {
    const filter = {
      orderCode,
      ...(actor.role === UserRole.ADMIN ? {} : { userId: new Types.ObjectId(actor.userId) }),
    };
    await this.expireLinks(filter);
    const transaction = await this.transactionModel
      .findOne(filter)
      .populate('packageId', 'name')
      .exec();

    if (!transaction) {
      throw new NotFoundException('Không tìm thấy giao dịch với mã này');
    }

    if (this.isUnconfirmed(transaction) && queryParams?.vnp_SecureHash &&
        verifyVnpaySignature(queryParams, this.configService.get<string>('VNPAY_HASH_SECRET') || '')) {
      this.assertPaymentMatches(transaction, queryParams);
      await this.applyResult(transaction, queryParams);
    }

    const pkg = transaction.packageId as unknown as CoinPackageDocument;

    return {
      orderCode: transaction.orderCode,
      packageName: pkg ? pkg.name : 'Gói Nạp Xu',
      amount: transaction.amount,
      coinAmount: transaction.coinAmount,
      bonusCoin: transaction.bonusCoin,
      totalCoin: transaction.totalCoin,
      status: transaction.status,
      transactionNo: transaction.transactionNo,
      bankCode: transaction.bankCode,
      payDate: transaction.payDate,
      createdAt: transaction.createdAt,
      updatedAt: transaction.updatedAt,
    };
  }

  async getMyTransactions(userId: string, dto: QueryMyTransactionsDto) {
    const page = Math.max(1, dto.page || 1);
    const limit = Math.max(1, Math.min(100, dto.limit || 10));
    const userObjectId = new Types.ObjectId(userId);

    await this.expireLinks({ userId: userObjectId });
    const filter: Record<string, any> = { userId: userObjectId };

    if (dto.status) {
      filter.status = dto.status;
    }

    if (dto.search?.trim()) {
      const regex = new RegExp(escapeRegex(dto.search.trim()), 'i');
      filter.$or = [{ orderCode: regex }, { transactionNo: regex }];
    }

    const [items, totalItems] = await Promise.all([
      this.transactionModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('packageId', 'name')
        .lean()
        .exec(),
      this.transactionModel.countDocuments(filter).exec(),
    ]);

    return {
      items: items.map((item) => {
        const pkg = item.packageId as unknown as { name?: string } | null;
        return {
          _id: String(item._id),
          orderCode: item.orderCode,
          packageName: pkg?.name || 'Gói Nạp Xu',
          amount: item.amount,
          coinAmount: item.coinAmount,
          bonusCoin: item.bonusCoin,
          totalCoin: item.totalCoin,
          status: item.status,
          expiresAt: item.expiresAt,
          linkExpired: item.vnpResponseCode === 'EXPIRED',
          transactionNo: item.transactionNo ?? null,
          bankCode: item.bankCode ?? null,
          cardType: item.cardType ?? null,
          payDate: item.payDate ?? null,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        };
      }),
      pagination: buildPaginationMeta(totalItems, page, limit),
    };
  }

  async adminGetTransactions(dto: QueryTransactionsDto) {
    const range = resolveDateRange(dto);
    await this.expireLinks({});
    const page = Math.max(1, dto.page || 1);
    const limit = Math.max(1, Math.min(100, dto.limit || 10));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = {};

    if (dto.status) {
      filter.status = dto.status;
    }

    if (dto.search && dto.search.trim()) {
      const searchKeyword = dto.search.trim();
      const regex = new RegExp(escapeRegex(searchKeyword), 'i');

      const matchingUsers = await this.userModel
        .find({
          $or: [{ displayName: regex }, { email: regex }],
        })
        .select('_id')
        .lean()
        .exec();

      const userIds = matchingUsers.map((u) => u._id);

      filter.$or = [
        { orderCode: regex },
        { transactionNo: regex },
        ...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
      ];
    }

    const sortField = dto.sortBy || 'createdAt';
    const sortDirection = dto.sortOrder === 'asc' ? 1 : -1;

    const timezone = 'Asia/Ho_Chi_Minh';
    const monthly = range.allTime || range.dayCount > 62;
    const success = { $eq: ['$status', TransactionStatus.SUCCESS] };
    const [report] = await this.transactionModel.aggregate<{
      items: TransactionDocument[];
      timeline: { period: string; revenue: number; transactions: number; coins: number }[];
      totals: { _id: TransactionStatus; count: number; amount: number; coins: number; liveAmount: number; missing: number; sandbox: number; unknown: number }[];
    }>([
      { $match: filter },
      // Derive the environment per order. The current gateway can change after testing.
      { $set: {
        environment: { $switch: {
          branches: [
            { case: { $regexMatch: { input: { $ifNull: ['$paymentUrl', ''] }, regex: /^https:\/\/sandbox\.vnpayment\.vn\//i } }, then: 'sandbox' },
            { case: { $regexMatch: { input: { $ifNull: ['$paymentUrl', ''] }, regex: /^https:\/\/pay\.vnpay\.vn\//i } }, then: 'live' },
          ],
          default: 'unknown',
        } },
        paidAt: { $cond: [success, { $dateFromString: {
          dateString: '$payDate', format: '%Y%m%d%H%M%S', timezone, onError: null, onNull: null,
        } }, null] },
      } },
      { $unset: 'paymentUrl' },
      { $set: { reportAt: { $ifNull: ['$paidAt', '$createdAt'] } } },
      { $match: { ...dateRangeMatch('reportAt', range), ...(dto.environment ? { environment: dto.environment } : {}) } },
      { $facet: {
        items: [{ $sort: { [sortField]: sortDirection, _id: sortDirection } }, { $skip: skip }, { $limit: limit }],
        totals: [{ $group: {
          _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' }, coins: { $sum: '$totalCoin' },
          liveAmount: { $sum: { $cond: [{ $eq: ['$environment', 'live'] }, '$amount', 0] } },
          missing: { $sum: { $cond: [{ $eq: ['$paidAt', null] }, 1, 0] } },
          sandbox: { $sum: { $cond: [{ $eq: ['$environment', 'sandbox'] }, 1, 0] } },
          unknown: { $sum: { $cond: [{ $eq: ['$environment', 'unknown'] }, 1, 0] } },
        } }],
        timeline: [
          { $group: {
            _id: { $dateToString: { date: '$reportAt', timezone, format: monthly ? '%Y-%m' : '%Y-%m-%d' } },
            revenue: { $sum: { $cond: [success, '$amount', 0] } },
            transactions: { $sum: { $cond: [success, 1, 0] } },
            coins: { $sum: { $cond: [success, '$totalCoin', 0] } },
          } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, period: '$_id', revenue: 1, transactions: 1, coins: 1 } },
        ],
      } },
    ]);
    const items = await this.transactionModel.populate(report.items, [
      { path: 'userId', select: 'displayName email avatarUrl', options: { lean: true } },
      { path: 'packageId', select: 'name', options: { lean: true } },
    ]);
    const total = report.totals.reduce((sum, row) => sum + row.count, 0);
    const paid = report.totals.find(row => row._id === TransactionStatus.SUCCESS);
    return {
      items,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
      stats: {
        liveAmount: paid?.liveAmount ?? 0,
        totalRevenue: paid?.amount ?? 0,
        totalTransactions: total,
        successCount: paid?.count ?? 0,
        pendingCount: report.totals.find(row => row._id === TransactionStatus.PENDING)?.count ?? 0,
        failedCount: report.totals.find(row => row._id === TransactionStatus.FAILED)?.count ?? 0,
        totalCoinSold: paid?.coins ?? 0,
        missingPaidAt: paid?.missing ?? 0,
        sandboxCount: report.totals.reduce((sum, row) => sum + row.sandbox, 0),
        unknownCount: report.totals.reduce((sum, row) => sum + row.unknown, 0),
      },
      timeline: report.timeline,
    };
  }
}

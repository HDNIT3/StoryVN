import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../../../common/dto/pagination.dto.js';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';
import { authorSlugBase } from '../author-slug.js';
import { bankDetailsError } from '../author-bank.js';
import { MailService } from '../../mail/mail.service.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { CreateAuthorRequestDto } from '../dto/create-author-request.dto.js';
import { QueryAuthorRequestsDto } from '../dto/query-author-requests.dto.js';
import {
  ReviewAction,
  ReviewAuthorRequestDto,
} from '../dto/review-author-request.dto.js';
import { UpdateAuthorProfileDto } from '../dto/update-author-profile.dto.js';
import { UpdateAuthorRequestDto } from '../dto/update-author-request.dto.js';
import {
  AuthorProfile,
  AuthorProfileDocument,
  AuthorProfileStatus,
} from '../schemas/author-profile.schema.js';
import {
  AuthorRequest,
  AuthorRequestDocument,
  AuthorRequestStatus,
} from '../schemas/author-request.schema.js';
import { NotificationType } from '../../notifications/schemas/notification.schema.js';
import {
  User,
  UserDocument,
  UserRole,
  UserStatus,
} from '../schemas/user.schema.js';

function authorRequestDetails(
  dto: CreateAuthorRequestDto,
  trimmedPenName: string,
) {
  return {
    penName: trimmedPenName,
    biography: dto.biography ? dto.biography.trim() : null,
    website: dto.website ? dto.website.trim() : null,
    socialLinks: dto.socialLinks || {},
    bankName: dto.bankName ? dto.bankName.trim() : null,
    bankAccountNumber: dto.bankAccountNumber
      ? dto.bankAccountNumber.trim()
      : null,
    bankAccountName: dto.bankAccountName
      ? dto.bankAccountName.trim().toUpperCase()
      : null,
    reason: dto.reason ? dto.reason.trim() : null,
  };
}

type BankFields = 'bankName' | 'bankAccountNumber' | 'bankAccountName';
function applyBankDetails(
  target: Pick<AuthorRequestDocument, BankFields>,
  dto: Pick<UpdateAuthorRequestDto, BankFields>,
) {
  if (dto.bankName !== undefined)
    target.bankName = dto.bankName ? dto.bankName.trim() : null;
  if (dto.bankAccountNumber !== undefined) {
    target.bankAccountNumber = dto.bankAccountNumber
      ? dto.bankAccountNumber.trim()
      : null;
  }
  if (dto.bankAccountName !== undefined) {
    target.bankAccountName = dto.bankAccountName
      ? dto.bankAccountName.trim().toUpperCase()
      : null;
  }
}

function applyRequestDetails(
  request: AuthorRequestDocument,
  dto: UpdateAuthorRequestDto,
) {
  if (dto.biography !== undefined)
    request.biography = dto.biography ? dto.biography.trim() : null;
  if (dto.website !== undefined)
    request.website = dto.website ? dto.website.trim() : null;
  if (dto.socialLinks !== undefined) request.socialLinks = dto.socialLinks;
  applyBankDetails(request, dto);
  if (dto.reason !== undefined)
    request.reason = dto.reason ? dto.reason.trim() : null;
}

function applyProfileDetails(
  authorProfile: AuthorProfileDocument,
  dto: UpdateAuthorProfileDto,
) {
  if (dto.coverUrl !== undefined) {
    authorProfile.coverUrl = dto.coverUrl ? dto.coverUrl.trim() : null;
  }
  if (dto.biography !== undefined) {
    authorProfile.biography = dto.biography ? dto.biography.trim() : null;
  }
  if (dto.website !== undefined) {
    authorProfile.website = dto.website ? dto.website.trim() : null;
  }
  if (dto.socialLinks !== undefined) {
    authorProfile.socialLinks = dto.socialLinks || {};
  }
  applyBankDetails(authorProfile, dto);
}

@Injectable()
export class AuthorRequestsService {
  private readonly logger = new Logger(AuthorRequestsService.name);

  private literalPattern(value: string, exact = false): RegExp {
    if (typeof value !== 'string' || value.length > 200) {
      throw new BadRequestException(
        'Bút danh hoặc từ khóa tìm kiếm tối đa 200 ký tự',
      );
    }
    if (exact && value.trim().length < 2) {
      throw new BadRequestException(
        'Bút danh phải có ít nhất 2 ký tự, không tính khoảng trắng ở đầu và cuối',
      );
    }
    const escaped = value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(exact ? `^${escaped}$` : escaped, 'i');
  }

  constructor(
    @InjectModel(AuthorRequest.name)
    private authorRequestModel: Model<AuthorRequestDocument>,
    @InjectModel(AuthorProfile.name)
    private authorProfileModel: Model<AuthorProfileDocument>,
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    private mailService: MailService,
    private notificationsService: NotificationsService,
  ) {}

  async createRequest(userId: string, dto: CreateAuthorRequestDto) {
    const bankError = bankDetailsError(dto);
    if (bankError) throw new BadRequestException(bankError);
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException(ErrorCode.USER_NOT_FOUND);
    }

    if (
      user.role === UserRole.AUTHOR ||
      user.role === UserRole.MANAGER ||
      user.role === UserRole.ADMIN
    ) {
      throw new BadRequestException(ErrorCode.ALREADY_AUTHOR);
    }

    const existingPending = await this.authorRequestModel.findOne({
      userId: new Types.ObjectId(userId),
      status: AuthorRequestStatus.PENDING,
    });
    if (existingPending) {
      throw new BadRequestException(ErrorCode.AUTHOR_REQUEST_PENDING);
    }

    const trimmedPenName = dto.penName.trim();
    const existingPenName = await this.authorProfileModel.findOne({
      penName: { $regex: this.literalPattern(trimmedPenName, true) },
    });
    if (existingPenName) {
      throw new BadRequestException(ErrorCode.PEN_NAME_ALREADY_EXISTS);
    }

    const previousRejected = await this.authorRequestModel.findOne({
      userId: new Types.ObjectId(userId),
      status: AuthorRequestStatus.REJECTED,
    });

    let savedRequest: AuthorRequestDocument;

    if (previousRejected) {
      Object.assign(
        previousRejected,
        authorRequestDetails(dto, trimmedPenName),
      );
      previousRejected.status = AuthorRequestStatus.PENDING;
      previousRejected.adminNote = null;
      previousRejected.processedBy = null;
      previousRejected.processedAt = null;
      savedRequest = await previousRejected.save();
    } else {
      const newRequest = new this.authorRequestModel({
        userId: user._id,
        ...authorRequestDetails(dto, trimmedPenName),
        status: AuthorRequestStatus.PENDING,
      });
      savedRequest = await newRequest.save();
    }

    this.notifyAdminsAboutAuthorRequest(
      user,
      trimmedPenName,
      savedRequest._id.toString(),
    ).catch(() => {});

    this.notificationsService
      .create({
        userId: user._id.toString(),
        type: NotificationType.MODERATION,
        title: '⏳ Đã gửi đơn đăng ký tác giả',
        message: `Đơn đăng ký tác giả với bút danh "${trimmedPenName}" của bạn đã được gửi thành công và đang chờ xét duyệt.`,
        referenceId: savedRequest._id.toString(),
      })
      .catch(() => {});

    return savedRequest;
  }

  async getAuthorProfileAndRequestStatus(userId: string) {
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException(ErrorCode.USER_NOT_FOUND);
    }

    const [latestRequest, authorProfile] = await Promise.all([
      this.authorRequestModel
        .findOne({ userId: new Types.ObjectId(userId) })
        .sort({ createdAt: -1 })
        .populate('processedBy', 'displayName email'),
      this.authorProfileModel.findOne({ userId: new Types.ObjectId(userId) }),
    ]);

    const isProcessed = latestRequest
      ? latestRequest.status !== AuthorRequestStatus.PENDING
      : false;

    const canEdit = latestRequest
      ? latestRequest.status === AuthorRequestStatus.PENDING ||
        latestRequest.status === AuthorRequestStatus.REJECTED
      : false;

    return {
      currentRole: user.role,
      isAuthor: user.role === UserRole.AUTHOR,
      isProcessed,
      canEdit,
      request: latestRequest,
      authorProfile,
    };
  }

  async updatePendingOrRejectedRequest(
    userId: string,
    dto: UpdateAuthorRequestDto,
  ) {
    const bankError = bankDetailsError(dto);
    if (bankError) throw new BadRequestException(bankError);
    const request = await this.authorRequestModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 });

    if (!request) {
      throw new NotFoundException(ErrorCode.AUTHOR_REQUEST_NOT_FOUND);
    }

    if (request.status === AuthorRequestStatus.APPROVED) {
      throw new BadRequestException(ErrorCode.AUTHOR_REQUEST_CANNOT_EDIT);
    }
    request.$where = { status: request.status, updatedAt: request.updatedAt };

    if (
      dto.penName &&
      dto.penName.trim().toLowerCase() !== request.penName.toLowerCase()
    ) {
      const trimmedPenName = dto.penName.trim();
      const existingPenName = await this.authorProfileModel.findOne({
        penName: { $regex: this.literalPattern(trimmedPenName, true) },
      });
      if (existingPenName) {
        throw new BadRequestException(ErrorCode.PEN_NAME_ALREADY_EXISTS);
      }
      request.penName = trimmedPenName;
    }

    applyRequestDetails(request, dto);

    const wasRejected = request.status === AuthorRequestStatus.REJECTED;
    if (wasRejected) {
      request.status = AuthorRequestStatus.PENDING;
      request.adminNote = null;
      request.processedBy = null;
      request.processedAt = null;
    }

    let saved: AuthorRequestDocument;
    try {
      saved = await request.save();
    } catch (error) {
      if (
        ['DocumentNotFoundError', 'VersionError'].includes(
          (error as Error).name,
        )
      ) {
        throw new ConflictException(
          'Đơn đăng ký vừa được cập nhật hoặc xét duyệt. Vui lòng tải lại.',
        );
      }
      throw error;
    }

    if (wasRejected) {
      const user = await this.userModel.findById(userId);
      if (user) {
        this.notifyAdminsAboutAuthorRequest(
          user,
          request.penName,
          saved._id.toString(),
        ).catch(() => {});
      }
    }

    return saved;
  }

  async updateAuthorProfile(userId: string, dto: UpdateAuthorProfileDto) {
    const bankError = bankDetailsError(dto);
    if (bankError) throw new BadRequestException(bankError);
    const authorProfile = await this.authorProfileModel.findOne({
      userId: new Types.ObjectId(userId),
    });

    if (!authorProfile) {
      throw new NotFoundException(ErrorCode.AUTHOR_PROFILE_NOT_FOUND);
    }

    if (
      dto.penName &&
      dto.penName.trim().toLowerCase() !== authorProfile.penName.toLowerCase()
    ) {
      const trimmedPenName = dto.penName.trim();
      const existingPenName = await this.authorProfileModel.findOne({
        penName: { $regex: this.literalPattern(trimmedPenName, true) },
        userId: { $ne: authorProfile.userId },
      });
      if (existingPenName) {
        throw new BadRequestException(ErrorCode.PEN_NAME_ALREADY_EXISTS);
      }
      authorProfile.penName = trimmedPenName;
    }

    applyProfileDetails(authorProfile, dto);

    return authorProfile.save();
  }

  async getAuthorProfile(userId: string) {
    const authorProfile = await this.authorProfileModel.findOne({
      userId: new Types.ObjectId(userId),
    });
    if (!authorProfile) {
      throw new NotFoundException(ErrorCode.AUTHOR_PROFILE_NOT_FOUND);
    }
    return authorProfile;
  }

  async findAllRequests(
    query: QueryAuthorRequestsDto,
    reviewerRole: UserRole = UserRole.ADMIN,
  ): Promise<PaginatedResult<AuthorRequestDocument>> {
    const { status, search, page = 1, limit = 10 } = query;
    const filter: Record<string, any> = {};

    if (status) {
      filter.status = status;
    }

    if (search && search.trim()) {
      const searchRegex = this.literalPattern(search);
      const matchingUsers = await this.userModel.distinct('_id', {
        $or: [{ email: searchRegex }, { displayName: searchRegex }],
      });
      filter.$or = [
        { penName: searchRegex },
        { userId: { $in: matchingUsers } },
        ...(reviewerRole === UserRole.ADMIN
          ? [
              { bankAccountName: searchRegex },
              { bankAccountNumber: searchRegex },
            ]
          : []),
      ];
    }

    const skip = ((page || 1) - 1) * (limit || 10);

    const [
      items,
      totalItems,
      pendingCount,
      approvedCount,
      rejectedCount,
      allCount,
    ] = await Promise.all([
      this.authorRequestModel
        .find(filter)
        .select(
          reviewerRole === UserRole.MANAGER
            ? '-bankName -bankAccountNumber -bankAccountName'
            : '',
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'email displayName avatarUrl role status')
        .populate('processedBy', 'email displayName role')
        .exec(),
      this.authorRequestModel.countDocuments(filter),
      this.authorRequestModel.countDocuments({
        status: AuthorRequestStatus.PENDING,
      }),
      this.authorRequestModel.countDocuments({
        status: AuthorRequestStatus.APPROVED,
      }),
      this.authorRequestModel.countDocuments({
        status: AuthorRequestStatus.REJECTED,
      }),
      this.authorRequestModel.countDocuments({}),
    ]);

    return {
      items,
      pagination: buildPaginationMeta(totalItems, page, limit),
      counts: {
        all: allCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    } as any;
  }

  private async resolveApprovalSlug(
    profile: AuthorProfileDocument | null,
    penName: string,
    session: ClientSession,
  ) {
    let slug = profile?.slug;
    if (!slug) {
      const base = authorSlugBase(penName);
      for (let suffix = 1; suffix <= 10000; suffix++) {
        const candidate = suffix === 1 ? base : `${base}-${suffix}`;
        if (
          !(await this.authorProfileModel
            .exists({ slug: candidate })
            .session(session))
        ) {
          slug = candidate;
          break;
        }
      }
      if (!slug)
        throw new ConflictException(
          'Chưa thể tạo đường dẫn tác giả. Vui lòng thử lại.',
        );
    }
    return slug;
  }

  private async approveRequestProfile(
    request: AuthorRequestDocument,
    targetUser: UserDocument,
    session: ClientSession,
  ): Promise<void> {
    if (targetUser.role !== UserRole.USER) {
      throw new ConflictException(
        'Quyền tài khoản đã thay đổi. Vui lòng tải lại đơn đăng ký.',
      );
    }
    const duplicatePenName = await this.authorProfileModel
      .findOne({
        penName: {
          $regex: this.literalPattern(request.penName, true),
        },
        userId: { $ne: targetUser._id },
      })
      .session(session);
    if (duplicatePenName)
      throw new BadRequestException(ErrorCode.PEN_NAME_ALREADY_EXISTS);
    const profile = await this.authorProfileModel
      .findOne({ userId: targetUser._id })
      .session(session);
    const slug = await this.resolveApprovalSlug(
      profile,
      request.penName,
      session,
    );
    await this.authorProfileModel.updateOne(
      { userId: targetUser._id },
      {
        $set: {
          slug,
          penName: request.penName,
          biography: request.biography,
          website: request.website,
          socialLinks: request.socialLinks,
          bankName: request.bankName,
          bankAccountNumber: request.bankAccountNumber,
          bankAccountName: request.bankAccountName,
          status: AuthorProfileStatus.ACTIVE,
        },
      },
      { upsert: true, session },
    );
    const promoted = await this.userModel.updateOne(
      { _id: targetUser._id, role: UserRole.USER },
      { $set: { role: UserRole.AUTHOR }, $inc: { versionToken: 1 } },
      { session },
    );
    if (promoted.matchedCount !== 1)
      throw new ConflictException('Quyền tài khoản đã thay đổi.');
  }

  async reviewRequest(
    requestId: string,
    reviewerId: string,
    dto: ReviewAuthorRequestDto,
  ) {
    if (
      !Types.ObjectId.isValid(requestId) ||
      !Types.ObjectId.isValid(reviewerId)
    ) {
      throw new BadRequestException(ErrorCode.INVALID_OBJECT_ID);
    }
    let outcome:
      { request: AuthorRequestDocument; targetUser: UserDocument } | undefined;
    // Slug collisions must restart the transaction, never reuse an aborted session.
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        outcome = await this.authorRequestModel.db.transaction(
          async (session) => {
            const request = await this.authorRequestModel.findOneAndUpdate(
              {
                _id: new Types.ObjectId(requestId),
                status: AuthorRequestStatus.PENDING,
              },
              {
                $set: {
                  status: dto.status,
                  processedBy: new Types.ObjectId(reviewerId),
                  processedAt: new Date(),
                  adminNote: dto.adminNote?.trim() || null,
                },
              },
              { returnDocument: 'after', session },
            );
            if (!request) {
              const exists = await this.authorRequestModel
                .exists({ _id: requestId })
                .session(session);
              if (!exists)
                throw new NotFoundException(ErrorCode.AUTHOR_REQUEST_NOT_FOUND);
              throw new ConflictException(
                ErrorCode.AUTHOR_REQUEST_ALREADY_PROCESSED,
              );
            }
            const targetUser = await this.userModel
              .findById(request.userId)
              .session(session);
            if (!targetUser)
              throw new NotFoundException(ErrorCode.USER_NOT_FOUND);
            if (dto.status === ReviewAction.APPROVED) {
              await this.approveRequestProfile(request, targetUser, session);
            }
            return { request, targetUser };
          },
        );
        break;
      } catch (error) {
        const duplicate = error as {
          code?: number;
          keyPattern?: Record<string, number>;
        };
        if (
          duplicate.code !== 11000 ||
          (!duplicate.keyPattern?.slug && !duplicate.keyPattern?.userId)
        )
          throw error;
        if (attempt === 3)
          throw new ConflictException(
            'Hồ sơ tác giả vừa thay đổi. Vui lòng tải lại và thử lại.',
          );
      }
    }
    if (!outcome)
      throw new ConflictException('Không thể xử lý đơn. Vui lòng thử lại.');
    const { request, targetUser } = outcome;
    const approved = dto.status === ReviewAction.APPROVED;
    // External effects happen once, after commit (transaction callbacks may retry).
    const mail = approved
      ? this.mailService.sendAuthorRequestApproved(
          targetUser.email,
          targetUser.displayName,
          request.penName,
        )
      : this.mailService.sendAuthorRequestRejected(
          targetUser.email,
          targetUser.displayName,
          request.penName,
          dto.adminNote?.trim(),
        );
    mail.catch((err) =>
      this.logger.error(
        `Gửi email kết quả đăng ký tác giả thất bại: ${err.message}`,
      ),
    );
    this.notificationsService
      .notifyAuthorRequestResult(
        targetUser._id.toString(),
        approved,
        request.penName,
        approved ? undefined : dto.adminNote?.trim(),
      )
      .catch(() => {});
    return {
      message: approved
        ? 'Chấp thuận yêu cầu và đã nâng cấp quyền AUTHOR thành công'
        : 'Từ chối yêu cầu nâng cấp tác giả thành công',
      request,
    };
  }

  private async notifyAdminsAboutAuthorRequest(
    applicantUser: UserDocument,
    penName: string,
    requestId: string,
  ): Promise<void> {
    try {
      const adminsAndManagers = await this.userModel
        .find(
          {
            role: { $in: [UserRole.ADMIN, UserRole.MANAGER] },
            status: UserStatus.ACTIVE,
          },
          '_id',
        )
        .lean();

      const adminIds = adminsAndManagers.map((u) => u._id.toString());
      if (adminIds.length > 0) {
        await this.notificationsService.notifyNewAuthorRequestToAdmins(
          adminIds,
          applicantUser.displayName,
          penName,
          applicantUser._id.toString(),
          requestId,
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Lỗi gửi thông báo đơn tác giả tới Admin/Manager: ${msg}`,
      );
    }
  }
}

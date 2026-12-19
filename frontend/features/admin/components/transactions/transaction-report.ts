import type { TDocumentDefinitions, Content } from "pdfmake/interfaces";
import type { AdminTransactionsResponse, QueryTransactionsParams } from "@/features/payments/types";
import { paymentService } from "@/features/payments/services/payment.service";
import { exportStatisticsExcel, type ExcelSheet } from "@/components/statistics/export-statistics";

const statuses = { SUCCESS: "Thành công", PENDING: "Chờ xác nhận", FAILED: "Thất bại" };
const sources = { sandbox: "Thử nghiệm", live: "Thật", unknown: "Chưa rõ" };
const number = (n: number) => n.toLocaleString("vi-VN");
const local = (date: string) => new Date(date).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const day = (date: string) => date.split("-").reverse().join("/");

export function buildReport(result: AdminTransactionsResponse, params: QueryTransactionsParams) {
  const { items, stats, timeline } = result;
  const range = { startDate: params.startDate, endDate: params.endDate };
  const period = range.startDate && range.endDate ? day(range.startDate) + " – " + day(range.endDate) : "Toàn bộ thời gian";
  const notes = [
    [params.environment ? sources[params.environment] : "Mọi môi trường", params.status ? statuses[params.status] : "Mọi trạng thái", params.search && "Tìm theo " + params.search].filter(Boolean).join("  •  "),
    "Tính tiền và Xu của đơn thành công theo giờ thanh toán VNPay (UTC+7). Các đơn khác dùng giờ tạo.",
    "Tiền nạp thành công qua cổng thật trong bộ lọc " + number(stats.liveAmount) + " VND.",
    stats.sandboxCount && number(stats.sandboxCount) + " đơn thử nghiệm. Tách riêng trước khi đối soát tiền thật.",
    stats.unknownCount && number(stats.unknownCount) + " đơn chưa xác định môi trường thanh toán.",
    stats.missingPaidAt && number(stats.missingPaidAt) + " đơn thành công thiếu giờ thanh toán, tạm dùng giờ tạo. Cần đối chiếu.",
    "Báo cáo đối soát nội bộ. Chưa trừ phí, hoàn tiền hoặc tính thuế.",
  ].filter((note): note is string => typeof note === "string");
  const sheets: ExcelSheet[] = [
    { name: "Tổng hợp", columns: ["Tổng đơn", "Thành công", "Chờ xác nhận", "Thất bại", "Tiền nạp (VND)", "Xu đã cấp"],
      rows: [[stats.totalTransactions, stats.successCount, stats.pendingCount, stats.failedCount, stats.totalRevenue, stats.totalCoinSold]] },
    { name: "Theo kỳ", columns: ["Kỳ ghi nhận", "Đơn thành công", "Tiền nạp (VND)", "Xu đã cấp"],
      rows: timeline.map(t => [day(t.period), t.transactions, t.revenue, t.coins]) },
    { name: "Chi tiết giao dịch", columns: ["Mã đơn", "Mã VNPay", "Ngân hàng", "Ngày ghi nhận", "Mốc thời gian", "Môi trường", "Trạng thái", "Giá trị đơn (VND)", "Tiền nạp (VND)", "Xu đã cấp"],
      rows: items.map(t => [t.orderCode, t.transactionNo || "—", t.bankCode || "—", local(t.reportAt),
        t.paidAt ? "Thanh toán" : "Tạo đơn", sources[t.environment], statuses[t.status], t.amount,
        t.status === "SUCCESS" ? t.amount : 0, t.status === "SUCCESS" ? t.totalCoin : 0]) },
  ];
  return { filename: "StoryVN-nap-xu", range, period, notes, sheets };
}

export function pdfDefinition(report: ReturnType<typeof buildReport>): TDocumentDefinitions {
  const green = "#205946";
  const tables = report.sheets.map((sheet, index): Content => ({
    margin: [0, 12, 0, 0],
    table: {
      headerRows: 2, dontBreakRows: true, keepWithHeaderRows: 1,
      widths: index === 2 ? [115, 60, 50, 95, 55, 59, 60, 78, 78, 53] : sheet.columns.map(() => "*"),
      body: [
        [{ text: sheet.name, colSpan: sheet.columns.length, bold: true, color: green, fontSize: 11, margin: [0, 3, 0, 4] }, ...sheet.columns.slice(1).map(() => "")],
        sheet.columns.map(text => ({ text, bold: true, color: "white", fillColor: green, margin: [0, 3, 0, 3] })),
        ...sheet.rows.map((row, i) => row.map(value => ({
          text: typeof value === "number" ? number(value) : String(value ?? ""),
          fillColor: i % 2 ? "#ffffff" : "#edf5ef", margin: [0, 3, 0, 3] as [number, number, number, number],
          bold: index === 0, fontSize: index === 0 ? 11 : 8,
        }))),
      ],
    },
    layout: "noBorders",
  }));
  return {
    pageOrientation: "landscape", pageSize: "A4", pageMargins: [32, 32, 32, 42],
    defaultStyle: { fontSize: 8, color: "#233c35" },
    footer: (page, count) => ({ margin: [32, 10, 32, 0], color: "#536b64", columns: [
      { text: "StoryVN   /   Đối soát nạp Xu   •   " + report.period + (report.notes.some(n => n.includes("đơn thử nghiệm")) ? "   •   Có dữ liệu thử nghiệm" : "") },
      { text: "Trang " + page + " / " + count, alignment: "right", width: 100 },
    ] }),
    content: [
      { text: "StoryVN     /     BÁO CÁO ĐỐI SOÁT NẠP XU", bold: true, color: green, fontSize: 17 },
      { text: report.period + "     •     Xuất lúc " + local(new Date().toISOString()), margin: [0, 6, 0, 5], fontSize: 10, bold: true },
      ...report.notes.map(text => ({ text, lineHeight: 1.3, color: text.includes("đơn thử nghiệm") ? "#a14312" : "#455f54" })),
      ...tables,
    ],
  };
}

export async function exportTransactions(params: QueryTransactionsParams, format: "pdf" | "xlsx") {
  const fetchPage = async (page: number) => (await paymentService.adminGetTransactions({ ...params, page, limit: 100 })).data;
  const first = await fetchPage(1);
  if (!first?.items.length) throw new Error("Không có giao dịch để xuất.");
  const items = [...first.items];
  const changed = "Dữ liệu vừa thay đổi. Hãy làm mới và xuất lại báo cáo.";
  for (let page = 2; page <= first.meta.totalPages; page++) {
    const next = await fetchPage(page);
    if (!next || JSON.stringify(next.stats) !== JSON.stringify(first.stats) ||
        JSON.stringify(next.timeline) !== JSON.stringify(first.timeline)) throw new Error(changed);
    items.push(...next.items);
  }
  const paid = items.filter(t => t.status === "SUCCESS");
  if (items.length !== first.meta.total || new Set(items.map(t => t._id)).size !== items.length ||
      paid.filter(t => t.environment === "live").reduce((sum, t) => sum + t.amount, 0) !== first.stats.liveAmount ||
      paid.length !== first.stats.successCount || paid.reduce((sum, t) => sum + t.amount, 0) !== first.stats.totalRevenue ||
      paid.reduce((sum, t) => sum + t.totalCoin, 0) !== first.stats.totalCoinSold) throw new Error(changed);
  const report = buildReport({ ...first, items }, params);
  if (format === "xlsx") return exportStatisticsExcel(report);
  const [{ default: pdf }, { default: fonts }] = await Promise.all([import("pdfmake/build/pdfmake"), import("pdfmake/build/vfs_fonts")]);
  const suffix = params.startDate ? params.startDate + "_" + params.endDate : "tat-ca";
  await new Promise<void>(resolve => pdf.createPdf(pdfDefinition(report), undefined, undefined, fonts)
    .download(report.filename + "_" + suffix + ".pdf", resolve));
}

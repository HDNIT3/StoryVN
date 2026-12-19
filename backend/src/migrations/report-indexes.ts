import mongoose, { type Connection } from 'mongoose';
import { pathToFileURL } from 'node:url';

/** Allow multiple reports from the same user for the same target. */
export async function removeLegacyReportIndex(
  connection: Connection,
  apply = false,
) {
  const reports = connection.collection('content_reports');
  const indexes = await reports.indexes();
  const legacy = indexes.filter(
    (index) =>
      index.name &&
      index.unique &&
      Object.keys(index.key).length === 3 &&
      index.key.targetType === 1 &&
      index.key.targetId === 1 &&
      index.key.userId === 1,
  );
  if (apply) {
    for (const index of legacy) {
      try {
        await reports.dropIndex(index.name!);
      } catch (error) {
        // Another deployment may have completed the same idempotent repair.
        if ((error as { code?: number }).code !== 27) throw error;
      }
    }
  }
  return legacy.map((index) => index.name!);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri)
    throw new Error('Vui lòng cung cấp MONGODB_URI của môi trường cần sửa.');
  const connection = await mongoose
    .createConnection(uri, { autoIndex: false })
    .asPromise();
  try {
    const apply = process.argv.includes('--apply');
    const indexes = await removeLegacyReportIndex(connection, apply);
    console.log(
      indexes.length
        ? `${apply ? 'Đã gỡ' : 'Dự kiến gỡ'} chỉ mục cũ: ${indexes.join(', ')}. Không thay đổi báo cáo hoặc chỉ mục khác.`
        : 'Không có chỉ mục báo cáo duy nhất cũ cần gỡ.',
    );
    if (!apply) console.log('Chế độ xem trước. Thêm --apply để áp dụng.');
  } finally {
    await connection.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error(
      'Không thể sửa chỉ mục. Kiểm tra MONGODB_URI, kết nối và quyền quản lý chỉ mục.',
    );
    process.exitCode = 1;
  });
}

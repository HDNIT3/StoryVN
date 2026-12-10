import mongoose, { type Connection } from 'mongoose';
import { pathToFileURL } from 'node:url';

/** Remove only the obsolete single-field username index; preserve users and other indexes. */
export async function repairLegacyUserIndexes(
  connection: Connection,
  apply = false,
) {
  const users = connection.collection('users');
  const indexes = await users.indexes();
  const legacy = indexes.filter(
    (index) =>
      index.name &&
      index.unique &&
      Object.keys(index.key).length === 1 &&
      index.key.username === 1,
  );
  if (apply) {
    for (const index of legacy) {
      try {
        await users.dropIndex(index.name!);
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
    const indexes = await repairLegacyUserIndexes(connection, apply);
    console.log(
      indexes.length
        ? `${apply ? 'Đã gỡ' : 'Dự kiến gỡ'} chỉ mục cũ: ${indexes.join(', ')}. Không thay đổi tài khoản hoặc chỉ mục khác.`
        : 'Không có chỉ mục username duy nhất cũ cần gỡ.',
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

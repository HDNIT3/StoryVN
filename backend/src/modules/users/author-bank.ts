type BankDetails = {
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
};

// Partial details are allowed on a profile, but withdrawals require all three.
export function bankDetailsError(details: BankDetails, required = false): string | null {
  const bank = details.bankName?.trim();
  const number = details.bankAccountNumber?.trim();
  const owner = details.bankAccountName?.trim();
  if (required && (!bank || !number || !owner)) {
    return 'Vui lòng điền đầy đủ ngân hàng, số tài khoản và tên chủ tài khoản trong hồ sơ';
  }
  if (number && !/^[0-9]+$/.test(number)) {
    return 'Số tài khoản ngân hàng chỉ được chứa chữ số';
  }
  if (bank && !/\p{L}.*\p{L}/u.test(bank)) {
    return 'Tên ngân hàng phải có ít nhất hai chữ cái';
  }
  if (owner && !/\p{L}.*\p{L}/u.test(owner)) {
    return 'Tên chủ tài khoản phải có ít nhất hai chữ cái';
  }
  return null;
}

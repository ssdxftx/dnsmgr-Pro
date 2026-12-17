/** 与彩虹 DNS 上游一致：RecordId 只允许字母、数字、下划线和连字符，长度 1-128。 */
export function isSafeRecordId(RecordId: unknown): boolean {
  return (typeof RecordId === 'string' || typeof RecordId === 'number') && /^[A-Za-z0-9_-]{1,128}$/.test(String(RecordId));
}

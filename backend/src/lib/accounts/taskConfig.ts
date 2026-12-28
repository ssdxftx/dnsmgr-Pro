import { findAnyVaultDekForUser } from '../vault/service.js';
import { readAccountConfig } from '../secret.js';
import { isUserEncrypted } from '../vault/keys.js';

export async function loadAccountConfig(acct: any): Promise<Record<string, any>> {
  const ownerUid = Number(acct?.owner_uid || 0);
  // 只有个人保险库密文才需要 DEK；共享账户和未加密的历史配置不应每次查 user_vault。
  const dek = ownerUid > 0 && isUserEncrypted(acct?.config) ? await findAnyVaultDekForUser(ownerUid) : null;
  const { config, state } = readAccountConfig(acct?.config, dek);
  if (state === 'locked') throw new Error('保险库已锁定，无法读取私有账户凭证');
  if (state === 'error') throw new Error('私有账户凭证无法解密');
  return config;
}

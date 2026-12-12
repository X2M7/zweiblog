export function initializationHeaders(key: string) {
  return /^[a-f0-9]{64}$/i.test(key) ? { Authorization: `Bearer ${key}` } : undefined;
}

export async function fetchInit(body: unknown, key: string) {
  const headers = initializationHeaders(key);
  if (!headers) throw new Error('请输入有效的初始化密钥。Enter the setup key from init.key.');
  const response = await fetch('/api/admin/init', {
    method: 'POST',
    redirect: 'error',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 403) {
    throw new Error('请重新读取 init.key 后重试。Read the current setup key and try again.');
  }
  if (!response.ok || (await response.json()).statusCode !== 200) {
    throw new Error('初始化失败，请检查服务状态。Setup failed. Check the server status.');
  }
}

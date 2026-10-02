const DEFAULT_SITE_URL = 'https://tuhepdf.cn';

export const SITE_URL = (process.env.SITE_URL || DEFAULT_SITE_URL).replace(
  /\/+$/,
  ''
);

export const BASE_PATH = (process.env.BASE_URL || '/').replace(/\/+$/, '');

export function buildSiteUrl(pagePath = '') {
  const siteBase = `${SITE_URL}${BASE_PATH}`;
  return pagePath ? `${siteBase}/${pagePath.replace(/^\/+/, '')}` : siteBase;
}

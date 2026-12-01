export interface RegionOption {
  /** Canonical stored value in `team.province`. */
  value: string;
  zh: string;
  en: string;
}

export interface CountryOption {
  code: string;
  zh: string;
  en: string;
}

export const SUPPORTED_COUNTRIES: readonly CountryOption[] = [
  { code: 'CN', zh: '中国', en: 'China' },
] as const;

/**
 * China's 34 provincial-level divisions. Values match the backend
 * `CN_PROVINCES` constant and BOT generator (`CITY_TO_PROVINCE`).
 */
export const CN_PROVINCES: readonly RegionOption[] = [
  { value: '北京', zh: '北京', en: 'Beijing' },
  { value: '上海', zh: '上海', en: 'Shanghai' },
  { value: '天津', zh: '天津', en: 'Tianjin' },
  { value: '重庆', zh: '重庆', en: 'Chongqing' },
  { value: '广东', zh: '广东', en: 'Guangdong' },
  { value: '浙江', zh: '浙江', en: 'Zhejiang' },
  { value: '江苏', zh: '江苏', en: 'Jiangsu' },
  { value: '山东', zh: '山东', en: 'Shandong' },
  { value: '四川', zh: '四川', en: 'Sichuan' },
  { value: '湖北', zh: '湖北', en: 'Hubei' },
  { value: '湖南', zh: '湖南', en: 'Hunan' },
  { value: '河南', zh: '河南', en: 'Henan' },
  { value: '河北', zh: '河北', en: 'Hebei' },
  { value: '福建', zh: '福建', en: 'Fujian' },
  { value: '安徽', zh: '安徽', en: 'Anhui' },
  { value: '陕西', zh: '陕西', en: 'Shaanxi' },
  { value: '辽宁', zh: '辽宁', en: 'Liaoning' },
  { value: '吉林', zh: '吉林', en: 'Jilin' },
  { value: '黑龙江', zh: '黑龙江', en: 'Heilongjiang' },
  { value: '江西', zh: '江西', en: 'Jiangxi' },
  { value: '山西', zh: '山西', en: 'Shanxi' },
  { value: '云南', zh: '云南', en: 'Yunnan' },
  { value: '贵州', zh: '贵州', en: 'Guizhou' },
  { value: '广西', zh: '广西', en: 'Guangxi' },
  { value: '海南', zh: '海南', en: 'Hainan' },
  { value: '甘肃', zh: '甘肃', en: 'Gansu' },
  { value: '内蒙古', zh: '内蒙古', en: 'Inner Mongolia' },
  { value: '新疆', zh: '新疆', en: 'Xinjiang' },
  { value: '宁夏', zh: '宁夏', en: 'Ningxia' },
  { value: '青海', zh: '青海', en: 'Qinghai' },
  { value: '西藏', zh: '西藏', en: 'Tibet' },
  { value: '香港', zh: '香港', en: 'Hong Kong' },
  { value: '澳门', zh: '澳门', en: 'Macau' },
  { value: '台湾', zh: '台湾', en: 'Taiwan' },
] as const;

export function getCountryLabel(code: string, locale: string): string {
  const match = SUPPORTED_COUNTRIES.find((c) => c.code === code);
  if (!match) return code;
  return locale.startsWith('zh') ? match.zh : match.en;
}

export function getProvinceLabel(value: string, locale: string): string {
  const match = CN_PROVINCES.find((p) => p.value === value);
  if (!match) return value;
  return locale.startsWith('zh') ? match.zh : match.en;
}

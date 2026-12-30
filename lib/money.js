// The money used in each country, by ISO country code.
const BY_CURRENCY = {
  EUR: 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK MC SM VA AD ME XK GP MQ GF RE YT',
  USD: 'US EC SV PA PR GU VI ZW TL MH FM PW BQ TC VG', GBP: 'GB IM JE GG', INR: 'IN', JPY: 'JP', CNY: 'CN', AUD: 'AU KI NR TV', CAD: 'CA', CHF: 'CH LI',
  NZD: 'NZ CK', SGD: 'SG', HKD: 'HK', MOP: 'MO', KRW: 'KR', THB: 'TH', IDR: 'ID', MYR: 'MY', PHP: 'PH', VND: 'VN', KHR: 'KH', LAK: 'LA', MMK: 'MM', MNT: 'MN', BND: 'BN',
  AED: 'AE', SAR: 'SA', QAR: 'QA', KWD: 'KW', BHD: 'BH', OMR: 'OM', ILS: 'IL', JOD: 'JO', LBP: 'LB', IQD: 'IQ', TRY: 'TR', AZN: 'AZ', AMD: 'AM', GEL: 'GE',
  KZT: 'KZ', UZS: 'UZ', KGS: 'KG', TJS: 'TJ', PKR: 'PK', BDT: 'BD', LKR: 'LK', NPR: 'NP', BTN: 'BT', MVR: 'MV', TWD: 'TW',
  EGP: 'EG', MAD: 'MA', TND: 'TN', DZD: 'DZ', ZAR: 'ZA', NAD: 'NA', BWP: 'BW', NGN: 'NG', GHS: 'GH', KES: 'KE', TZS: 'TZ', UGX: 'UG', RWF: 'RW', ETB: 'ET', MUR: 'MU', SCR: 'SC', MGA: 'MG', ZMW: 'ZM', MZN: 'MZ', AOA: 'AO', GMD: 'GM', CVE: 'CV',
  XOF: 'SN CI BJ BF ML NE TG GW', XAF: 'CM GA CG TD CF GQ',
  BRL: 'BR', MXN: 'MX', ARS: 'AR', CLP: 'CL', COP: 'CO', PEN: 'PE', UYU: 'UY', BOB: 'BO', PYG: 'PY', CRC: 'CR', GTQ: 'GT', HNL: 'HN', NIO: 'NI', DOP: 'DO', JMD: 'JM', CUP: 'CU', BSD: 'BS', BBD: 'BB', TTD: 'TT', BZD: 'BZ',
  XCD: 'AG DM GD KN LC VC', FJD: 'FJ', PGK: 'PG', WST: 'WS', TOP: 'TO', VUV: 'VU', XPF: 'PF NC',
  SEK: 'SE', NOK: 'NO', DKK: 'DK GL FO', ISK: 'IS', PLN: 'PL', CZK: 'CZ', HUF: 'HU', RON: 'RO', RSD: 'RS', BAM: 'BA', MKD: 'MK', ALL: 'AL', MDL: 'MD', RUB: 'RU', UAH: 'UA', BYN: 'BY'
}

const BY_COUNTRY = Object.fromEntries(Object.entries(BY_CURRENCY).flatMap(([currency, countries]) => countries.split(' ').map((country) => [country, currency])))

export const currencyOf = (countryCode) => (Object.hasOwn(BY_COUNTRY, String(countryCode).toUpperCase()) ? BY_COUNTRY[String(countryCode).toUpperCase()] : null)

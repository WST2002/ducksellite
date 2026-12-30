// The money used in each country, by ISO country code.
const BY_CURRENCY = {
  EUR: 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK MC SM VA AD ME XK',
  USD: 'US EC SV PA PR GU VI ZW TL', GBP: 'GB IM JE GG', INR: 'IN', JPY: 'JP', CNY: 'CN', AUD: 'AU', CAD: 'CA', CHF: 'CH LI',
  NZD: 'NZ', SGD: 'SG', HKD: 'HK', KRW: 'KR', THB: 'TH', IDR: 'ID', MYR: 'MY', PHP: 'PH', VND: 'VN', AED: 'AE', SAR: 'SA',
  QAR: 'QA', KWD: 'KW', BHD: 'BH', OMR: 'OM', ILS: 'IL', TRY: 'TR', EGP: 'EG', ZAR: 'ZA', NGN: 'NG', KES: 'KE', MAD: 'MA',
  BRL: 'BR', MXN: 'MX', ARS: 'AR', CLP: 'CL', COP: 'CO', PEN: 'PE', SEK: 'SE', NOK: 'NO', DKK: 'DK GL', ISK: 'IS', PLN: 'PL',
  CZK: 'CZ', HUF: 'HU', RON: 'RO', BGN: 'BG', RUB: 'RU', UAH: 'UA', PKR: 'PK', BDT: 'BD', LKR: 'LK', NPR: 'NP', TWD: 'TW',
  KZT: 'KZ', GEL: 'GE', RSD: 'RS', TND: 'TN', GHS: 'GH', TZS: 'TZ', UGX: 'UG', ETB: 'ET', JOD: 'JO', MUR: 'MU', MVR: 'MV', BTN: 'BT'
}

const BY_COUNTRY = Object.fromEntries(Object.entries(BY_CURRENCY).flatMap(([currency, countries]) => countries.split(' ').map((country) => [country, currency])))

export const currencyOf = (countryCode) => BY_COUNTRY[String(countryCode).toUpperCase()] ?? null
export const isCurrency = (code) => typeof code === 'string' && /^[A-Z]{3}$/.test(code)

// Pix "copia e cola" estático (BR Code, padrão EMV QRCPS-MPM do Banco Central, Manual de Padrões
// para Iniciação do Pix). Gera o texto e confere com o leitor abaixo (TLV + CRC16-CCITT-FALSE).

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

export interface PixInput {
  key: string;
  keyType: PixKeyType;
  receiverName: string;
  city: string;
  amount: number;
  /** Identificador da cobrança (aluno + mês). Só A-Z, a-z, 0-9; até 25. */
  txid: string;
  description?: string;
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** Sem acento, só ASCII imprimível (os bancos recusam acento no nome e na cidade). */
export const pixAscii = (value: string, max: number) => value
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9 .\-@]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizePixKey(key: string, type: PixKeyType): string {
  const raw = key.trim();
  if (type === 'cpf' || type === 'cnpj') return raw.replace(/\D/g, '');
  if (type === 'email') return raw.toLowerCase();
  if (type === 'phone') {
    const digits = raw.replace(/\D/g, '');
    return `+${digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`}`;
  }
  return raw.toLowerCase();
}

export function validatePixKey(key: string, type: PixKeyType): string | null {
  const k = normalizePixKey(key, type);
  if (type === 'cpf' && k.length !== 11) return 'CPF deve ter 11 dígitos.';
  if (type === 'cnpj' && k.length !== 14) return 'CNPJ deve ter 14 dígitos.';
  if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) return 'E-mail inválido.';
  if (type === 'phone' && !/^\+55\d{10,11}$/.test(k)) return 'Celular com DDD, por exemplo (11) 99999-9999.';
  if (type === 'random' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(k)) return 'Chave aleatória no formato do banco (36 caracteres).';
  return null;
}

export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export const pixTxid = (value: string) => value.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';

export function buildPixPayload(input: PixInput): string {
  const key = normalizePixKey(input.key, input.keyType);
  const description = input.description ? pixAscii(input.description, 40) : '';
  let account = tlv('00', 'br.gov.bcb.pix') + tlv('01', key);
  if (description && account.length + 4 + description.length <= 99) account += tlv('02', description);
  const amount = Math.round(input.amount * 100) / 100;
  const body = tlv('00', '01')
    + tlv('26', account)
    + tlv('52', '0000')
    + tlv('53', '986')
    + (amount > 0 ? tlv('54', amount.toFixed(2)) : '')
    + tlv('58', 'BR')
    + tlv('59', pixAscii(input.receiverName, 25) || 'RECEBEDOR')
    + tlv('60', pixAscii(input.city, 15) || 'BRASIL')
    + tlv('62', tlv('05', pixTxid(input.txid)))
    + '6304';
  return body + crc16(body);
}

export interface PixFields { [id: string]: string | PixFields }

/** Leitor TLV com conferência do CRC: o mesmo que um app de banco faz antes de pagar. */
export function parsePixPayload(payload: string): { fields: PixFields; crcOk: boolean } {
  const parse = (s: string, nested: boolean): PixFields => {
    const out: PixFields = {};
    let i = 0;
    while (i < s.length) {
      const id = s.slice(i, i + 2);
      const len = Number(s.slice(i + 2, i + 4));
      if (!/^\d{2}$/.test(id) || !Number.isInteger(len)) throw new Error(`TLV inválido em ${i}`);
      const value = s.slice(i + 4, i + 4 + len);
      if (value.length !== len) throw new Error(`Tamanho inválido no campo ${id}`);
      out[id] = !nested && (id === '26' || id === '62') ? parse(value, true) : value;
      i += 4 + len;
    }
    return out;
  };
  const fields = parse(payload, false);
  const crcOk = typeof fields['63'] === 'string' && crc16(payload.slice(0, -4)) === fields['63'];
  return { fields, crcOk };
}

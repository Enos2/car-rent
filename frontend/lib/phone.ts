// Project: Via Nostra
// File: frontend/lib/phone.ts
// Purpose: Turns a phone number as people write it (0712 345 678, +254 712 345 678, 254712345678)
//          into the digits WhatsApp wants (254712345678, with the country code and nothing
//          else), and builds the WhatsApp links for chatting with a number and for sharing a
//          text. A number that cannot be understood gives nothing, so no broken link is shown.

// Kenya's country code, used when a number is written the local way.
const COUNTRY_CODE = '254';

export function whatsappDigits(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 0) {
    return null;
  }
  if (trimmed.startsWith('+')) {
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith('00')) {
    const rest = digits.slice(2);
    return rest.length >= 10 && rest.length <= 15 ? rest : null;
  }
  // The local way: 0712345678 (10 digits starting with 0).
  if (digits.startsWith('0') && digits.length === 10) {
    return `${COUNTRY_CODE}${digits.slice(1)}`;
  }
  // 712345678 (9 digits, a mobile number without the leading 0).
  if (digits.length === 9 && /^[17]/.test(digits)) {
    return `${COUNTRY_CODE}${digits}`;
  }
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

// A link that opens a WhatsApp chat with this number, or null.
export function whatsappChatUrl(phone: string): string | null {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}` : null;
}

// A link that opens WhatsApp with this text ready to send to anyone.
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// File: frontend/lib/phone.ts
// END OF FILE
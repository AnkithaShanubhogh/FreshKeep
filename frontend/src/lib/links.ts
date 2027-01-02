/** External link builders for calling, WhatsApp and maps. */

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function whatsappHref(phone: string, message?: string): string {
  const digits = phone.replace(/\D/g, "");
  const international = digits.length === 10 ? `91${digits}` : digits;
  const suffix = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${international}${suffix}`;
}

export function mapsHref(location: {
  latitude: number | null;
  longitude: number | null;
  address_line?: string;
  area?: string | null;
  city?: string;
  pincode?: string | null;
}): string {
  if (location.latitude !== null && location.longitude !== null) {
    return `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`;
  }
  const text = [location.address_line, location.area, location.city, location.pincode]
    .filter(Boolean)
    .join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`;
}

export function mailHref(email: string): string {
  return `mailto:${email}`;
}

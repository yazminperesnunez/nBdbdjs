/** pey responde CREATE_CODI_PN_ERROR + "El teléfono no está registrado en Banxico." cuando el número no tiene CoDi. */
export function isPhoneNotCodi(e: { type: string; message: string }): boolean {
  return e.type === 'CREATE_CODI_PN_ERROR' && /no est[aá] registrado/i.test(e.message);
}

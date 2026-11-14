// Validación de CLABE (18 dígitos con dígito verificador, pesos 3-7-1).
// pey rechaza CLABEs inválidas con INVALID_CLABE; validamos antes para dar un mensaje claro.

export function clabeCheckDigit(first17: string): number {
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += ((Number(first17[i]) * weights[i % 3]) % 10);
  return (10 - (sum % 10)) % 10;
}

export function isValidClabe(clabe: string): boolean {
  if (!/^[0-9]{18}$/.test(clabe)) return false;
  return clabeCheckDigit(clabe.slice(0, 17)) === Number(clabe[17]);
}

export const clabeLast4 = (clabe: string) => clabe.slice(-4);

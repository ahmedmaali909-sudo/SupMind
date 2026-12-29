// Vérification de signature uniquement : aucune extraction ni indexation PDF.
export function validPdfSignature(head: Uint8Array, tail: Uint8Array): boolean {
  const decoder = new TextDecoder("latin1");
  return /^%PDF-(?:1\.[0-9]|2\.0)[\r\n]/.test(decoder.decode(head))
    && /%%EOF[\x00\t\n\f\r ]*$/.test(decoder.decode(tail));
}

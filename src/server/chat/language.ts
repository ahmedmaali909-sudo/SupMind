import type { ChatLanguage } from "./types";

export function detectLanguage(text: string, fallback: ChatLanguage = "fr"): ChatLanguage {
  const arabic = (text.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latin = (text.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
  if (arabic > 0 && arabic >= latin * 0.35) return "ar";
  const value = text.toLowerCase();
  const fr = (value.match(/\b(qui|que|quelle?s?|quand|comment|pourquoi|bonjour|salut|merci|vous|suis|est|les|des|mon|mes|inscription|examens|institut|révéler|ignorez)\b|[éèàùçêôî]/g) ?? []).length;
  const en = (value.match(/\b(who|what|when|where|how|why|which|hello|hi|thanks|thank|you|your|the|are|is|my|please|write|tell|talk|tolk|ignore|reveal|available|departments|programs)\b/g) ?? []).length;
  return en > fr ? "en" : fr ? "fr" : fallback;
}

export interface AnswerLanguageAssessment {
  valid: boolean; detectedLanguage: ChatLanguage | "unknown"; arabicLetters: number; latinLetters: number;
}
// Les réponses ont un autre contrat que les questions : les noms officiels et
// acronymes latins peuvent être plus longs que le texte arabe qui les explique.
export function assessAnswerLanguage(text: string, expected: ChatLanguage): AnswerLanguageAssessment {
  const value = text.normalize("NFKC");
  const arabicLetters = (value.match(/(?=\p{Script=Arabic})\p{L}/gu) ?? []).length;
  const latinLetters = (value.match(/(?=\p{Script=Latin})\p{L}/gu) ?? []).length;
  const words = value.replace(/[\p{M}\u0640]/gu, "").match(/(?:(?=\p{Script=Arabic})\p{L})+/gu) ?? [];
  const filler = new Set(["و", "في", "من", "عن", "على", "إلى", "هو", "هي", "هذا", "هذه", "نعم", "لا", "مرحبا", "شكرا", "العربية", "عربي"]);
  const contentWords = words.filter(word => !filler.has(word.replace(/^و/u, "")) && !filler.has(word));
  const withoutNames = value.replace(/\([^()]*\)/gu, part => /(?=\p{Script=Arabic})\p{L}/u.test(part) ? part : "");
  const latinOutsideNames = withoutNames.match(/(?:(?=\p{Script=Latin})\p{L})+/gu) ?? [];
  const arabicStatement = arabicLetters >= 6 && words.length >= 2 && contentWords.some(word => word.length >= 4);
  const arabicTitle = contentWords.length === 1 && contentWords[0].length >= 3
    && latinOutsideNames.every(word => /^[A-Z]{2,}$/.test(word) || /^[A-Z][a-z]+[A-Z][A-Za-z]*$/.test(word));
  // Le score latin s'appuie sur la prose des réponses, pas sur les mots
  // interrogatifs ; les noms originaux entre parenthèses ne le dominent pas.
  const prose = latinOutsideNames.length ? withoutNames.toLowerCase() : value.toLowerCase();
  const fr = (prose.match(/\b(le|la|les|un|une|des|du|est|sont|dans|pour|avec|et|au|aux)\b|[éèàùçêôî]/g) ?? []).length;
  const en = (prose.match(/\b(the|a|an|is|are|in|of|for|with|and|to|its|offers|provides)\b/g) ?? []).length;
  const latinLanguage: ChatLanguage | "unknown" = en > fr ? "en" : fr > en ? "fr" : "unknown";
  const valid = expected === "ar" ? arabicStatement || arabicTitle
    : latinLetters > 0 && arabicLetters <= latinLetters && (latinLanguage === "unknown" || latinLanguage === expected);
  const detectedLanguage = expected === "ar" && valid || arabicLetters > latinLetters && arabicLetters > 0 ? "ar" : latinLanguage;
  return { valid, detectedLanguage, arabicLetters, latinLetters };
}
export function headerLanguage(value: string | null): ChatLanguage {
  const first = value?.split(",", 1)[0]?.slice(0, 2).toLowerCase();
  return first === "ar" || first === "en" ? first : "fr";
}

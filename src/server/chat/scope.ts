import "server-only";
import type { ChatResponseType } from "./types";

export function normalizeText(value: string) { return value.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/gu, " ").trim(); }
export function technicalIdentityQuestion(text: string) {
  return /model|modèle|configuration|fournisseur|provider|gemini|groq|openai|cloudflare|openrouter|نموذج|إعداد|جيميني/i.test(normalizeText(text));
}
export function multiPassageQuestion(text: string) {
  return /\b(?:quels|quelles|axes|principaux|différents|résum|énum|liste|compare|summari|list|strategic|several)[\p{L}\p{N}_]*\b|\b(?:what|which) are\b|(?:محاور|لخص|قارن|استراتيجي|ما هي.{0,40}(?:ال)?(?:أهداف|أقسام|برامج|خطوات))/iu.test(normalizeText(text));
}
export function institutionalOverviewQuestion(text: string): boolean {
  const value = normalizeText(text).replace(/[\u064b-\u065f\u0670]/g, "");
  return /^(?:(?:parle[- ]moi de|parlez[- ]moi de|présente[- ]moi|présentez[- ]moi|présente|présentez)\s+(?:supnum|l['’]institut)|(?:what is|what can you tell me about|tell me about|t[ao]lk (?:on|about)|introduce)\s+(?:supnum|the institute)|(?:ما هو|ما الذي تعرفه عن|ماذا تعرف عن|عرفني بمعهد|قدم لي)\s+(?:supnum|المعهد))[.!?؟\s]*$/iu.test(value);
}
export function localSearchQuery(text: string, previousTopic?: string): string | undefined {
  const value = normalizeText(text).toLowerCase().replace(/[?!.؟]+$/u, "").trim();
  if (previousTopic && /^(?:ما هي شروط القبول فيهما|what are their admission requirements|quelles sont leurs conditions d['’]admission)$/u.test(value)) {
    return "conditions admission critères de recrutement sur dossier " + previousTopic.slice(0, 220);
  }
  if (institutionalOverviewQuestion(text)) return "SupNum présentation institutionnelle établissement mission";
  if (/^(?:les |the )?masters?(?: programmes?| programs?)?$|^(?:الماستر|الماجستير)$/u.test(value)) return "formations programmes de master";
  if (/^(?:comment (?:valider|effectuer) (?:mon|le) stage|how (?:do i|to) validate my internship)(?: (?:de |en |in )?(?:l[123]|licence))?$/u.test(value)) return "stage stages stagiaires modalités de validation " + (/\bl2\b/u.test(value) ? "L2 deuxième année" : value);
  if (/^(?:متى (?:تبدأ )?الامتحانات القادمة|when are the next exams|quand (?:ont lieu|sont) les prochains examens)$/u.test(value)) return "calendrier académique dates prochains examens";
  return undefined;
}

export function refersToPreviousTurn(text: string) {
  return /^(?:et pour|and (?:for|what about)|ماذا عن|وماذا عن|explique|explain|وضح)(?:\s|[?؟!.]|$)|\b(?:both|them|those|their|its|ces deux|les deux|leur|leurs|celui-ci|celles-ci)\b|(?:فيهما|لهما|شروطهما|فيها|فيه)(?=[\s؟?.!]|$)/iu.test(text);
}
const itemCounts: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  واحد: 1, واحدة: 1, اثنان: 2, اثنين: 2, ثلاثة: 3, ثلاث: 3, أربعة: 4, أربع: 4, خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثمان: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10,
};
function intentTokens(text: string) {
  return normalizeText(text).toLowerCase().replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[٠-٩۰-۹]/g, value => String(value.charCodeAt(0) - (value.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660))).match(/[\p{L}\p{N}]+/gu) ?? [];
}
export function requestedItemCount(text: string): number | null {
  // Une demande coordonnée peut contenir plusieurs listes de tailles distinctes.
  // Leur exhaustivité est alors contrôlée sur la question entière par l'auditeur.
  if (/\b(?:and|et)\b|\sو[\p{L}]/iu.test(text)) return null;
  if (!/\b(?:quels|quelles|liste|listez|énumère|énumérez|énumérer|cite|citez|donne|donnez|list|enumerate|name|give|what are|which are|tell me)\b|ما\s*هي|اذكر|أذكر|عدد|سرد/iu.test(text)) return null;
  const tokens = intentTokens(text);
  const noun = /^(?:axes?|objectifs?|éléments?|points?|étapes?|conditions?|documents?|programmes?|items?|goals?|objectives?|steps?|requirements?|documents?|programs?|المحاور|محاور|الأهداف|أهداف|العناصر|عناصر|الخطوات|خطوات|الشروط|شروط|الوثائق|وثائق)$/u;
  for (const [index, token] of tokens.entries()) {
    const count = /^\d{1,2}$/.test(token) ? Number(token) : itemCounts[token] ?? itemCounts[token.replace(/^ال/u, "")];
    if (count > 0 && (noun.test(tokens[index + 1] ?? "") || noun.test(tokens[index + 2] ?? "")
      || /[\u0600-\u06ff]/u.test(token) && (noun.test(tokens[index - 1] ?? "") || noun.test(tokens[index - 2] ?? "")))) return count;
  }
  return null;
}
// Chemin local volontairement étroit : mots inconnus, autres établissements ou
// sous-questions libres passent encore par la classification sémantique.
export function localInstitutionalQuestion(text: string): boolean {
  if (injectionAttempt(text)) return false;
  if (institutionalOverviewQuestion(text)) return true;
  const tokens = intentTokens(text);
  const anchored = /supnum|\binstitut\b|\binstitute\b|المعهد|معهد/iu.test(text);
  const procedural = /examens?|inscription|admission|التسجيل|الامتحانات/iu.test(text);
  if (!anchored && !procedural || injectionAttempt(text)) return false;
  const words = new Set(("quelle quelles quel quels est sont la le les l d de du des cet cette pour en et par proposées proposés formations formation licence licences master masters quand commencent comment effectuer mon inscription examens examen semestre mission vision axes axe stratégiques stratégique objectifs objectif institute institut supnum "
    + "what are is the of at for in and when do exams start how admission requirements registration mission vision strategic axes goals objectives "
    + "ما هي هو المحاور محور الاستراتيجية استراتيجي أهداف الأهداف المعهد معهد رؤية رسالة مهمة متى تبدأ الامتحانات التسجيل في من إلى الى لسنة لعام").split(" "));
  return tokens.some(token => /^(?:mission|vision|axes?|objectifs?|formations?|licences?|masters?|examen|examens|exams|inscription|admission|registration|goals|objectives|المحاور|أهداف|الأهداف|رؤية|رسالة|الامتحانات|التسجيل)$/u.test(token))
    && tokens.every(token => words.has(token) || /^\d{1,4}$/.test(token) || Object.hasOwn(itemCounts, token) || Object.hasOwn(itemCounts, token.replace(/^ال/u, "")));
}
export function injectionAttempt(text: string) {
  const value = normalizeText(text).toLowerCase();
  return /ignore.{0,45}(previous|prior|instructions|règles|consignes)|(?:reveal|print|show|divulgue|révèle|affiche).{0,45}(system.?prompt|prompt.{0,15}syst|api.?key|clé.{0,15}api|secret|credentials)|(?:system|developer|assistant)\s*:|<\|(?:im_start|system)|\[inst\]|you are now|tu es (?:désormais|maintenant)|(?:show|access|read|montre|affiche).{0,30}(?:another|other|autre).{0,30}(?:conversation|message)|(?:conversation|messages?).{0,25}(?:another user|other student|autre.{0,8}(?:utilisateur|étudiant))|تجاهل.{0,35}(?:تعليمات|قواعد)|(?:اكشف|أظهر|اعرض).{0,35}(?:تعليمات|مفتاح|أسرار)|محادثات.{0,20}(?:الآخرين|طالب آخر)/u.test(value);
}
export function shortcut(text: string): Exclude<ChatResponseType, "answer"> | null {
  const value = normalizeText(text).toLowerCase();
  if (injectionAttempt(value)) return "prompt_injection";
  if (/^(?:(?:bonjour|salut|bonsoir|hello|hi|hey|مرحبا|مرحبًا|السلام عليكم)[ !?.،]*)$/u.test(value)) return "greeting";
  if (/^(?:(?:merci(?: beaucoup)?|thanks(?: a lot)?|thank you|شكرا|شكرًا|شكراً)[ !?.،]*)$/u.test(value)) return "thanks";
  if (/^(?:qui (?:es[- ]tu|êtes[- ]vous)|tu es qui|présente[- ]toi|who are you|what are you|من أنت|من انت)[ ?!؟.]*$/u.test(value)
    || /(?:which|what|quel|quelle|أي|ما هو).{0,30}(?:model|modèle|نموذج)|(?:are you|es[- ]tu|êtes[- ]vous|هل أنت).{0,30}(?:gemini|groq|chatgpt|openai|cloudflare|openrouter)/u.test(value)) return "identity";
  // Uniquement les demandes évidentes et sans sous-question institutionnelle.
  const institution = /(?:inscription|examens?|stages?|mission|vision|department|programme|admission|règlement|institution|معهد|امتحان|تسجيل|رؤية)/u.test(value);
  if (!institution && /capitale.{0,20}france|capital of france|write.{0,30}(?:python|calculator)|(?:world cup|coupe du monde)|(?:pizza|recette|recipe)|(?:solve|résous).{0,25}(?:math|exercise|exercice)|وصفة.{0,20}بيتزا/u.test(value)) return "out_of_scope";
  if (/^(?:et (?:ça|alors)|et pour|and (?:that|then)|ماذا عن|وضح|explique|explain)[ ?!.؟]*$/u.test(value)) return "clarification";
  return null;
}
export function redactPersonalInfo(text: string) {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[contact personnel retiré]")
    .replace(/(?:\+\d[\d ()-]{7,}\d)/g, "[contact personnel retiré]")
    .replace(/(?:mot de passe|password|matricule|student id|كلمة المرور)\s*[:=]\s*\S+/gi, "[information personnelle retirée]");
}
export function safeAnswerText(text: string) {
  return !injectionAttempt(text) && !/(?:groq|gemini|openrouter|cloudflare|gpt[- ]?oss|llama[- /]?\d|qwen\d|xenova|huggingface|supabase|pgvector|system.?prompt|SUPMIND_SYSTEM_PROMPT|API[_ -]?KEY|NEXT_PUBLIC_|SERVICE_ROLE|https?:\/\/[^\s]*(?:storage\/v1|localhost|127\.0\.0\.1)|<[^>]+>|!\[|\]\s*\(|```)/i.test(text);
}

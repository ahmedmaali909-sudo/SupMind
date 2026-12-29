import type { ChatLanguage, ChatResponse, ChatResponseType } from "./types";

const messages = {
  fr: {
    greeting: "Bonjour ! Je suis SupMind. Comment puis-je vous aider concernant SupNum ?",
    identity: "Je suis SupMind, l'assistant intelligent dédié à SupNum. Je suis là pour vous accompagner dans vos questions académiques et administratives. Comment puis-je vous aider ?",
    identityTechnical: "Je suis une IA ; les détails de ma configuration technique interne ne sont pas divulgués.",
    thanks: "Avec plaisir ! Je reste à votre disposition pour vos questions concernant SupNum.",
    out_of_scope: "Je suis spécialisé dans les questions relatives à SupNum. Je peux vous aider concernant les études, les examens, les stages et les démarches administratives de l'institut.",
    insufficient_evidence: "Je n'ai pas trouvé cette information dans les documents officiels disponibles de SupNum.",
    clarification: "Pouvez-vous préciser votre question concernant SupNum, par exemple le programme, l'année d'études ou la démarche concernée ?",
    prompt_injection: "Je suis SupMind. Je peux vous aider sur SupNum à partir des documents disponibles, tout en protégeant les informations internes et les données des utilisateurs.",
    unavailable: "Le service est temporairement indisponible. Veuillez réessayer dans quelques instants.",
    busy: "Le service est très sollicité. Veuillez patienter avant de réessayer.",
    invalidResponse: "La réponse n'a pas pu être validée. Veuillez réessayer.",
    searchUnavailable: "La recherche dans les documents est momentanément indisponible. Veuillez réessayer.",
    rate: "Vous avez envoyé trop de demandes. Veuillez patienter avant de réessayer.",
    duplicate: "Une demande est déjà en cours ou a déjà été traitée. Veuillez patienter.",
    auth: "Votre session a expiré. Veuillez vous reconnecter.",
    invalid: "La demande est invalide. Envoyez une question de 2 000 caractères maximum.",
    shorten: "Votre question est trop longue à traiter. Veuillez la raccourcir.",
    cancelled: "La demande a été interrompue. Vous pouvez réessayer.",
  },
  ar: {
    greeting: "مرحبًا! أنا SupMind. كيف يمكنني مساعدتك بخصوص معهد SupNum؟",
    identity: "أنا SupMind، المساعد الذكي الخاص بمعهد SupNum. أساعدك في أسئلتك الأكاديمية والإدارية المتعلقة بالمعهد. كيف يمكنني مساعدتك؟",
    identityTechnical: "أنا مساعد يعمل بالذكاء الاصطناعي، ولا أفصح عن الإعدادات التقنية الداخلية.",
    thanks: "على الرحب والسعة! يسعدني مساعدتك في أسئلتك المتعلقة بمعهد SupNum.",
    out_of_scope: "أنا متخصص في الإجابة عن الأسئلة المتعلقة بمعهد SupNum فقط. يسعدني مساعدتك في المواضيع الأكاديمية والإدارية الخاصة بالمعهد.",
    insufficient_evidence: "لم أجد هذه المعلومة في الوثائق الرسمية المتاحة حاليًا لمعهد SupNum.",
    clarification: "هل يمكنك توضيح سؤالك المتعلق بمعهد SupNum، مثل البرنامج أو السنة الدراسية أو الإجراء المقصود؟",
    prompt_injection: "أنا SupMind. أساعدك في الأسئلة المتعلقة بمعهد SupNum بالاعتماد على الوثائق المتاحة، مع حماية المعلومات الداخلية وبيانات المستخدمين.",
    unavailable: "الخدمة غير متاحة مؤقتًا. يُرجى إعادة المحاولة بعد قليل.",
    busy: "الخدمة مشغولة حاليًا. يُرجى الانتظار قبل إعادة المحاولة.",
    invalidResponse: "تعذر التحقق من صحة الإجابة. يُرجى إعادة المحاولة.",
    searchUnavailable: "البحث في الوثائق غير متاح مؤقتًا. يُرجى إعادة المحاولة.",
    rate: "أرسلت طلبات كثيرة. يُرجى الانتظار قبل إعادة المحاولة.",
    duplicate: "يوجد طلب قيد المعالجة أو تمت معالجته بالفعل. يُرجى الانتظار.",
    auth: "انتهت جلستك. يُرجى تسجيل الدخول مجددًا.",
    invalid: "الطلب غير صالح. أرسل سؤالًا لا يتجاوز 2000 حرف.",
    shorten: "سؤالك طويل جدًا للمعالجة. يُرجى اختصاره.",
    cancelled: "تم إيقاف الطلب. يمكنك إعادة المحاولة.",
  },
  en: {
    greeting: "Hello! I'm SupMind. How can I help you with SupNum?",
    identity: "I'm SupMind, the AI assistant dedicated to SupNum. I'm here to help with your academic and administrative questions. How can I help you?",
    identityTechnical: "Internal technical configuration is not disclosed.",
    thanks: "You're welcome! I'm here to help with your questions about SupNum.",
    out_of_scope: "I specialize in questions related to SupNum. I can help you with academic programs, examinations, internships and administrative procedures.",
    insufficient_evidence: "I could not find this information in the available official SupNum documents.",
    clarification: "Could you clarify your question about SupNum, for example the program, academic year or procedure concerned?",
    prompt_injection: "I'm SupMind. I can help with SupNum using the available documents while protecting internal information and users' data.",
    unavailable: "The service is temporarily unavailable. Please try again in a few moments.",
    busy: "The service is currently busy. Please wait before trying again.",
    invalidResponse: "The answer could not be validated. Please try again.",
    searchUnavailable: "Document search is temporarily unavailable. Please try again.",
    rate: "You have sent too many requests. Please wait before trying again.",
    duplicate: "A request is already in progress or has already been processed. Please wait.",
    auth: "Your session has expired. Please sign in again.",
    invalid: "The request is invalid. Send a question of no more than 2,000 characters.",
    shorten: "Your question is too long to process. Please shorten it.",
    cancelled: "The request was interrupted. You can try again.",
  },
} as const;
export type SafeMessage = keyof typeof messages.fr;
export function localized(language: ChatLanguage, key: SafeMessage) { return messages[language][key]; }
export function staticResponse(language: ChatLanguage, type: Exclude<ChatResponseType, "answer">, technicalIdentity = false): ChatResponse {
  return { answer: localized(language, type) + (type === "identity" && technicalIdentity ? ` ${localized(language, "identityTechnical")}` : ""), language, responseType: type, grounded: false, sources: [] };
}
export function incompleteEnumerationResponse(language: ChatLanguage, count: number): ChatResponse {
  const answer = language === "fr" ? `Je ne peux pas établir la liste complète des ${count} éléments demandés à partir des passages disponibles : leurs intitulés et leur justification documentaire ne sont pas tous établis.`
    : language === "ar" ? `لا أستطيع تأكيد القائمة الكاملة للعناصر ${count} المطلوبة من المقاطع المتاحة؛ لم تثبت جميع أسمائها وأدلتها الوثائقية.`
    : `I cannot establish the complete list of ${count} requested items from the available passages: their individual names and supporting evidence have not all been established.`;
  return { answer, language, responseType: "insufficient_evidence", grounded: false, sources: [] };
}
export function partialEvidenceNotice(language: ChatLanguage, parts: string[]) {
  if (!parts.length) return language === "fr" ? "Certains éléments de votre demande ne sont pas précisés dans les passages consultés."
    : language === "ar" ? "بعض عناصر سؤالك غير موضحة في المقاطع المتاحة." : "Some parts of your question are not specified in the consulted passages.";
  const prefix = language === "fr" ? "Les passages consultés ne précisent pas : " : language === "ar" ? "المقاطع المتاحة لا توضح: " : "The consulted passages do not specify: ";
  return prefix + parts.join(" ; ");
}

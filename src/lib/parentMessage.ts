export function normalizeNumInput(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]+/g, '')
    .trim();
}

export function normalizePhoneField(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\d+\s-]/g, '')
    .trimStart();
}

export function toWhatsAppHref(rawPhone: string, messageText: string): string | null {
  let digits = normalizeNumInput(rawPhone).replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && (digits.length === 9 || digits.length === 10)) {
    digits = `971${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;
}

export function toSmsHref(rawPhone: string, messageText: string): string | null {
  const cleaned = normalizeNumInput(rawPhone).replace(/[^\d+]/g, '');
  if (cleaned.replace(/\D/g, '').length < 7) return null;
  return `sms:${cleaned}?body=${encodeURIComponent(messageText)}`;
}

export function buildParentCompetitionMessage(params: {
  studentName: string;
  gradeName?: string;
  schoolName?: string;
  code: string;
}): string {
  const details = [params.gradeName, params.schoolName].filter(Boolean).join(' — ');
  const detailPart = details ? ` (${details})` : '';
  return [
    'السلام عليكم ورحمة الله وبركاته،',
    'وليَّ الأمر الفاضل / وليةَ الأمر الفاضلة،',
    '',
    `يسعدُنا ويشرفُنا في منصة «مِداد» التربوية أن نزفَّ إليكم بشرى اعتماد تسجيل الطالب/ة النجيب(ة): «${params.studentName}»${detailPart} رسميًّا في مسابقة:`,
    '«رحلتي في تحدي القراءة العربي — تحدي أبطال الصدارة»',
    'تلك المبادرة المعرفية الرائدة التي تُعنى بغرس شغف المطالعة الحرّة، والارتقاء بمهارات الفهم القرائي والتحليل الناقد والتلخيص الإبداعي بلغةٍ عربيةٍ فصيحةٍ أصيلة.',
    '',
    `رمز الدخول الخاص بالطالب/ة: ${params.code}`,
    '(يُرجى الاحتفاظ بهذا الرمز للولوج إلى المنصة واستكمال القراءات في أيّ وقتٍ ومن أيّ جهاز).',
    '',
    'ونحيطكم علمًا بأنّ الطالب/ة في حال إتمامه جميع الجوازات القرائية الخمسة بإتقانٍ وتمكّن، سيتم التواصل معكم رسميًّا من قِبل الفريق المسؤول بمدرسة الصدارة للاحتفاء بإنجازه وتكريمه المستحقّ.',
    '',
    'سائلين المولى عزّ وجلّ له/ها دوام التوفيق والرفعة والسداد،،',
    'الفريق التربوي والمشرف على تحدي أبطال الصدارة',
  ].join('\n');
}

import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  badges,
  grades,
  passports,
  platformSettings,
  questions,
  stories,
  teachers,
} from './schema.ts';

const DEFAULT_LEADERSHIP_PASSWORD_HASH =
  '5716f6d395b3cfb125e34eb37f6a5b87:856f230150ffdd3f0c8af1be9598d79075da70a8b5aefe299f7f6410de3755c9480e1225ed77387735616601acd6751da2fcab55bbfd05da9b5e6f95384880e1';

let seededConfirmed = false;
let seedingInFlight: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seededConfirmed) return;
  if (seedingInFlight) return seedingInFlight;

  seedingInFlight = (async () => {
    try {
      await seedInitialData();
      await seedHemamCornerData();
      seededConfirmed = true;
    } catch (error) {
      console.error('Database seeding failed:', error);
      throw new Error('Database initialization failed. Please try again later.', { cause: error });
    } finally {
      seedingInFlight = null;
    }
  })();

  return seedingInFlight;
}

async function seedInitialData(): Promise<void> {
  const existingSettings = await db
    .select({
      id: platformSettings.id,
      hero_image_url: platformSettings.hero_image_url,
      platform_name: platformSettings.platform_name,
      team_members: platformSettings.team_members,
    })
    .from(platformSettings)
    .where(eq(platformSettings.id, 1))
    .limit(1);

  if (existingSettings.length === 0) {
    const teamMembers = [
      { id: '6', role: 'مديرة نطاق 2.8', name: 'عائشة الغفلي' },
      { id: '5', role: 'مديرة المدرسة', name: 'مريم محمد سيف النيادي' },
      { id: '4', role: 'مساعد المدير', name: 'طلال معتوق النعيمي' },
      { id: '3', role: 'رئيس هيئة تدريس المواد العربية', name: 'صالحة مبارك البلوشي' },
      { id: '7', role: 'أمينة مركز مصادر التعلم', name: 'ميثة حمد الكعبي' },
      { id: '1', role: 'إعداد وتصميم', name: 'معلم اللغة العربية – محمد خليل' },
      { id: '2', role: 'فريق العمل', name: 'معلمو اللغة العربية بمدرسة الصدارة' },
    ];

    const sectionsConfig = [
      { key: 'hero', label: 'الواجهة الترحيبية والصورة الرئيسية', visible: true, order: 1 },
      { key: 'passports', label: 'الجوازات القرائية الخمسة', visible: true, order: 2 },
      { key: 'journey', label: 'مراحل رحلة القارئ', visible: true, order: 3 },
      { key: 'goals', label: 'أهداف المنصة ومهارات القراءة', visible: true, order: 4 },
      { key: 'badges', label: 'نظام التحفيز والأوسمة', visible: true, order: 5 },
      { key: 'stats', label: 'إحصائيات المنصة الحية', visible: true, order: 6 },
      { key: 'team', label: 'فريق الإعداد والإشراف', visible: true, order: 7 },
    ];

    const summaryRubric = [
      { id: 'main_idea', name: 'فهم الفكرة الرئيسة', maxScore: 4, description: 'تحديد الرسالة المحورية للقصة بدقة ووضوح' },
      { id: 'key_events', name: 'ذكر الأحداث المهمة', maxScore: 4, description: 'تضمين الأحداث المفصلية دون إسهاب مخل' },
      { id: 'coherence', name: 'ترتيب الأفكار والترابط', maxScore: 3, description: 'تسلسل منطقي وربط سليم بين الجمل' },
      { id: 'own_style', name: 'التعبير بأسلوب الطالب', maxScore: 4, description: 'إعادة الصياغة بلغة الطالب بعيداً عن النسخ الحرفي' },
      { id: 'language_accuracy', name: 'سلامة اللغة', maxScore: 3, description: 'صحة الإملاء والنحو وعلامات الترقيم' },
      { id: 'conciseness', name: 'الاختصار وعدم الحشو', maxScore: 2, description: 'الإيجاز المتوازن مع الحفاظ على المعنى الكامل' },
    ];

    const summaryRules = {
      minWords: 25,
      maxWords: 220,
      allowRevisionRequest: true,
      preventPaste: true,
    };

    const pointsConfig = {
      readingComplete: 20,
      correctAnswer: 10,
      summarySubmit: 30,
      vocabAdd: 10,
      passportComplete: 100,
    };

    const completionRules = {
      minReadPercent: 100,
      requireQuestions: true,
      requireSummary: true,
    };

    const defaultSections = ['1', '2', '3', '4', '5', '6', '7'];

    await db
      .insert(platformSettings)
      .values({
        id: 1,
        platform_name: 'مداد MIDAD',
        hero_title: 'رحلتي في تحدي القراءة العربي',
        hero_subtitle: 'تحدي أبطال الصدارة',
        hero_welcome:
          'منصة تربوية تفاعلية تصنع قارئًا مفكرًا ومبدعًا؛ ينتقل فيها الطالب عبر خمسة جوازات قرائية من الفهم العميق إلى التحليل والنقد والتلخيص وبناء كنز المفردات.',
        hero_cta_text: 'ابدأ رحلتك القرائية',
        hero_image_url: '/assets/aistudio/Gemini_Generated_Image_scpvdnscpvdnscpv_e6e29c16.jfif',
        hero_image_position: 'left',
        hero_image_fit: 'cover',
        logo_url: '',
        primary_color: '#0F5132',
        accent_color: '#B45309',
        school_name: 'مدرسة الصدارة',
        about_text:
          'مشروع تربوي متكامل يهدف إلى إعداد طلبة مدرسة الصدارة للمشاركة المتميزة في تحدي القراءة العربي عبر تدريب منهجي متدرج على القراءة الواعية، والاستنتاج، والنقد البناء، والتلخيص الذاتي.',
        team_members: JSON.stringify(teamMembers),
        sections_config: JSON.stringify(sectionsConfig),
        summary_rubric: JSON.stringify(summaryRubric),
        summary_rules: JSON.stringify(summaryRules),
        points_config: JSON.stringify(pointsConfig),
        completion_rules: JSON.stringify(completionRules),
        classroom_sections: JSON.stringify(defaultSections),
      })
      .onConflictDoNothing();
  } else {
    const existingRow = existingSettings[0];
    const updates: Partial<typeof platformSettings.$inferInsert> = {};
    if (!existingRow.hero_image_url) {
      updates.hero_image_url = '/assets/aistudio/Gemini_Generated_Image_scpvdnscpvdnscpv_e6e29c16.jfif';
    }
    if (existingRow.platform_name === 'رحلتي في تحدي القراءة العربي – تحدي أبطال الصدارة') {
      updates.platform_name = 'مداد MIDAD';
    }
    try {
      const parsedTeam = JSON.parse(existingRow.team_members || '[]') as Array<{
        id: string;
        role: string;
        name: string;
      }>;
      if (Array.isArray(parsedTeam)) {
        const idx = parsedTeam.findIndex(
          (m) => m.name?.includes('الكعبي') || m.id === '7'
        );
        if (idx === -1) {
          const nextTeam = [...parsedTeam];
          const insertAt = Math.min(4, nextTeam.length);
          nextTeam.splice(insertAt, 0, {
            id: '7',
            role: 'أمينة مركز مصادر التعلم',
            name: 'ميثة حمد الكعبي',
          });
          updates.team_members = JSON.stringify(nextTeam);
        } else if (
          parsedTeam[idx].name === 'ميثا الكعبي' ||
          parsedTeam[idx].role === 'أخصائية مركز مصادر التعلم'
        ) {
          const nextTeam = parsedTeam.map((m, i) =>
            i === idx ? { ...m, role: 'أمينة مركز مصادر التعلم', name: 'ميثة حمد الكعبي' } : m
          );
          updates.team_members = JSON.stringify(nextTeam);
        }
      }
    } catch {
      // ignore invalid JSON in legacy settings
    }
    if (Object.keys(updates).length > 0) {
      await db.update(platformSettings).set(updates).where(eq(platformSettings.id, 1));
    }
  }

  const [existingLeadership] = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(sql`LOWER(TRIM(${teachers.username})) = 'admin1234'`)
    .limit(1);

  if (!existingLeadership) {
    await db
      .insert(teachers)
      .values({
        username: 'Admin1234',
        full_name: 'الإشراف الإداري والقيادة العليا',
        password_hash: DEFAULT_LEADERSHIP_PASSWORD_HASH,
        specialty: 'القيادة العليا بالمدرسة',
        assigned_grades: '[]',
        assigned_sections: '[]',
        can_edit_content: 0,
        is_active: 1,
      })
      .onConflictDoNothing();
  }

  const [{ c: gradeCount }] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(grades);

  if (gradeCount === 0) {
    await db.insert(grades).values([
      { name: 'الصف الأول', level_order: 1, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الثاني', level_order: 2, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الثالث', level_order: 3, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الرابع', level_order: 4, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
    ]);

    const [g5] = await db
      .insert(grades)
      .values({
        name: 'الصف الخامس',
        level_order: 5,
        is_active: 1,
        description: 'المرحلة التجريبية الأولى — 5 جوازات قرائية تضم 50 موقعًا للقصص',
      })
      .returning({ id: grades.id });

    await db.insert(grades).values([
      { name: 'الصف السادس', level_order: 6, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف السابع', level_order: 7, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الثامن', level_order: 8, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف التاسع', level_order: 9, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف العاشر', level_order: 10, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الحادي عشر', level_order: 11, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
      { name: 'الصف الثاني عشر', level_order: 12, is_active: 1, description: 'متاح للتسجيل والقراءة في تحدي القراءة العربي' },
    ]);

    const passportDefs = [
      {
        title: 'جواز الانطلاق والاستكشاف',
        color: '#B91C1C',
        icon: 'compass',
        description: 'محطة البداية لبناء عادة القراءة الواعية، وفهم الفكرة الرئيسة، وتتبع الشخصيات والأحداث.',
        difficulty: 'مبتدئ',
        target_skills: ['الفكرة الرئيسة', 'فهم الشخصيات', 'استنتاج المعاني', 'التلخيص الموجّه'],
        order_index: 1,
        is_open: 1,
        unlock_condition_min_stories: 0,
        reward_title: 'وسام المستكشف الأول',
        summary_scaffolding_level: 1,
        summary_hints: [
          'ما الفكرة الرئيسة التي تدور حولها القصة؟',
          'من الشخصيات الأساسية التي حركت الأحداث؟',
          'رتّب القصة في ثلاث محطات: البداية، التحدي، النهاية والدرس المستفاد.',
        ],
      },
      {
        title: 'جواز التحليل والاستنتاج',
        color: '#0F5132',
        icon: 'search',
        description: 'الانتقال من الفهم الظاهري إلى قراءة ما بين السطور وتحليل الأسباب والنتائج.',
        difficulty: 'متوسط',
        target_skills: ['السبب والنتيجة', 'تحليل المواقف', 'الدليل النصي', 'الربط بين الأفكار'],
        order_index: 2,
        is_open: 1,
        unlock_condition_min_stories: 2,
        reward_title: 'وسام المحلل الذكي',
        summary_scaffolding_level: 2,
        summary_hints: [
          'تذكّر ربط كل حدث بسببه الحقيقي.',
          'تجنب نقل جمل كاملة من القصة واكتب بفهمك.',
        ],
      },
      {
        title: 'جواز القيم والمواقف',
        color: '#0369A1',
        icon: 'scale',
        description: 'استكشاف الرسائل الإنسانية والقيم التربوية وربط أحداث القصص بالحياة الواقعية.',
        difficulty: 'متقدم',
        target_skills: ['اكتشاف القيم', 'الربط بالواقع', 'تفسير السلوك', 'ترتيب الأحداث ذاتيًا'],
        order_index: 3,
        is_open: 1,
        unlock_condition_min_stories: 5,
        reward_title: 'وسام حارس القيم',
        summary_scaffolding_level: 3,
        summary_hints: ['رتّب الأفكار بتسلسل زمني واضح وأبرز القيمة الأساسية في ختام ملخصك.'],
      },
      {
        title: 'جواز النقد والتعبير',
        color: '#94A3B8',
        icon: 'feather',
        description: 'بناء الرأي الشخصي المدعوم بالحجة ومناقشة المواقف والأفكار بأسلوب لغوي مترابط.',
        difficulty: 'متمرس',
        target_skills: ['إبداء الرأي وتبريره', 'نقد الأفكار', 'المقارنة', 'صياغة أسلوبية متقنة'],
        order_index: 4,
        is_open: 1,
        unlock_condition_min_stories: 5,
        reward_title: 'وسام الناقد المتميز',
        summary_scaffolding_level: 4,
        summary_hints: ['اكتب ملخصًا متماسكًا موجزًا بأسلوبك الخاص.'],
      },
      {
        title: 'جواز الأبطال والإبداع',
        color: '#D97706',
        icon: 'award',
        description: 'المرحلة الختامية لتحدي أبطال الصدارة؛ تلخيص مستقل وإنتاج أفكار إبداعية مستلهمة من القراءة.',
        difficulty: 'بطل الصدارة',
        target_skills: ['التفكير الإبداعي', 'التلخيص المستقل', 'توظيف المفردات', 'التركيب والابتكار'],
        order_index: 5,
        is_open: 1,
        unlock_condition_min_stories: 5,
        reward_title: 'وسام فارس القراءة بالصدارة',
        summary_scaffolding_level: 5,
        summary_hints: [],
      },
    ];

    const insertedPassports = await db
      .insert(passports)
      .values(
        passportDefs.map((p) => ({
          grade_id: g5.id,
          title: p.title,
          color: p.color,
          icon: p.icon,
          description: p.description,
          difficulty: p.difficulty,
          target_skills: JSON.stringify(p.target_skills),
          order_index: p.order_index,
          is_open: p.is_open,
          unlock_condition_min_stories: p.unlock_condition_min_stories,
          reward_title: p.reward_title,
          summary_scaffolding_level: p.summary_scaffolding_level,
          summary_hints: JSON.stringify(p.summary_hints),
          track: 'general',
        }))
      )
      .returning({ id: passports.id });

    const [story1] = await db
      .insert(stories)
      .values({
        grade_id: g5.id,
        passport_id: insertedPassports[0].id,
        slot_number: 1,
        title: 'بوصلة اللؤلؤة المفقودة',
        author: 'محمد خليل',
        genre: 'مغامرة تربوية',
        difficulty: 'مبتدئ',
        summary_brief:
          'يعثر راشد في غرفة جده البحّار على صندوق خشبي قديم وبوصلة نحاسية تقوده إلى اكتشاف معنى الثروة الحقيقية.',
        cover_image: '/src/assets/images/story_pearl_compass_1795780627812.jpg',
        target_skills: JSON.stringify([
          'تحديد الفكرة الرئيسة',
          'استنتاج المعنى من السياق',
          'تحليل الشخصية',
          'السبب والنتيجة',
          'الربط بالحياة',
        ]),
        estimated_minutes: 6,
        paragraphs: JSON.stringify([
          'في حيٍّ هادئ يطلّ على شاطئ الخليج، اعتاد راشد أن يقضي أمسياته في مكتبة جده البحّار، يتأمل الخرائط الورقية القديمة ويسأل عن أسرار السفن الشراعية التي أبحرت يومًا بحثًا عن اللؤلؤ.',
          'ذات مساء، لفت انتباهه صندوق خشبي صغير مغلق بقفل نحاسي، وإلى جانبه بطاقة كتب عليها الجد بخط واضح: «لا تفتح هذا الصندوق إلا حين يشتد بك الشغف للمعرفة، وتذكر أن البوصلة لا تدل على الذهب وحده، بل على البصيرة».',
          'كانت تلك العبارة تُؤَرِّقُ تفكير راشد طوال الليل؛ ففتح الصندوق في الصباح التالي مع جده، فلم يجد فيه لآلئ ثمينة كما توقع، بل وجد بوصلة نحاسية لامعة، ودفتر رحلاتٍ سطّر فيه الجد أسماء الموانئ التي زارها، والكتب التي قرأها على متن السفينة.',
          'جلس الجد مبتسمًا وقال: «كنت أبحث في أعماق البحر عن اللؤلؤ، لكنني أدركت بعد سنوات أن اللؤلؤة التي لا تفنى هي الكلمة الطيبة والعقل المثقف؛ فالمال قد يضيع في عاصفة، أما المعرفة فتبقى معك أينما أبحرت».',
          'في تلك اللحظة تَلألَأت عينا راشد فرحًا، فقد فهم لماذا احتفظ جده بالدفتر والبوصلة معًا؛ فالكتب كانت بوصلته التي أرشدته في قراراته الصعبة، ومنحته الصبر حين اشتدت أمواج البحر.',
          'منذ ذلك اليوم، خصص راشد دفترًا خاصًا به سمّاه «بوصلة المعرفة»، يسجّل فيه كل قصة يقرؤها والكلمات الجديدة التي يكتشفها، ليصنع لنفسه رحلة لا تقل جمالًا عن رحلات البحّارة الأوائل.',
        ]),
        key_vocab: JSON.stringify([
          { word: 'الشغف', meaning: 'الحب الشديد والتعلق الصادق بالشيء والاهتمام به' },
          { word: 'البصيرة', meaning: 'الفهم العميق والقدرة على تمييز الصواب والحكمة' },
          { word: 'تُؤَرِّقُ', meaning: 'تشغل البال وتمنع النوم من شدة التفكير' },
          { word: 'تَلألَأت', meaning: 'أشرقت ولمعت ببريق واضح' },
        ]),
        story_mode: 'traditional',
        status: 'published',
      })
      .returning({ id: stories.id });

    await db.insert(questions).values([
      {
        story_id: story1.id,
        order_index: 1,
        question_type: 'main_idea',
        prompt: 'ما الفكرة الرئيسة التي أراد الجد أن يغرسها في نفس حفيده راشد من خلال الصندوق؟',
        options: JSON.stringify([
          'أنّ الإبحار في البحار البعيدة هو الطريقة الوحيدة للنجاح',
          'أنّ المعرفة والثقافة هما الثروة الحقيقية التي تدوم وتوجّه الإنسان',
          'أنّ الاحتفاظ بالصناديق الخشبية يحفظ الذكريات القديمة من التلف',
          'أنّ البحث عن اللؤلؤ يحتاج إلى خرائط ورقية دقيقة قبل السفر',
        ]),
        correct_answer: 'أنّ المعرفة والثقافة هما الثروة الحقيقية التي تدوم وتوجّه الإنسان',
        model_answer: '',
        feedback_explanation:
          'أحسنت! شبّه الجد الكتب والمعرفة بالبوصلة واللؤلؤة الباقية لأنها ترشد الإنسان في حياته ولا تزول كالمال.',
        feedback_focus: 'انتبه إلى الحوار الذي دار بين الجد وراشد في الفقرة الرابعة عندما قارن بين اللؤلؤ والمعرفة.',
        skill_tag: 'تحديد الفكرة الرئيسة',
        difficulty: 'مبتدئ',
        is_active: 1,
      },
      {
        story_id: story1.id,
        order_index: 2,
        question_type: 'context_meaning',
        prompt: 'ما المعنى الأقرب لكلمة «تُؤَرِّقُ» في جملة: «كانت تلك العبارة تُؤَرِّقُ تفكير راشد طوال الليل»؟',
        options: JSON.stringify([
          'تُضحك وتُدخل السرور إلى قلبه',
          'تُبعد عنه الرغبة في القراءة والبحث',
          'تشغل تفكيره وتجعله مستيقظًا يتأمل معناها',
          'تجعله ينسى ما قرأه في مكتبة جده',
        ]),
        correct_answer: 'تشغل تفكيره وتجعله مستيقظًا يتأمل معناها',
        model_answer: '',
        feedback_explanation:
          'استنتاج دقيق من السياق! وجود عبارة «طوال الليل» مع دهشة راشد من البطاقة يدل على أن العبارة شغلت باله ومنعته من النوم.',
        feedback_focus: 'اربط الكلمة بما بعدها (طوال الليل) وما قبلها (بطاقة غامضة أثارت فضوله).',
        skill_tag: 'استنتاج معنى من السياق',
        difficulty: 'مبتدئ',
        is_active: 1,
      },
      {
        story_id: story1.id,
        order_index: 3,
        question_type: 'analyze_character',
        prompt: 'كيف تغيّر شعور راشد تجاه ما وجده داخل الصندوق بين بداية فتحه ونهاية حديث جده؟',
        options: JSON.stringify([
          'تحوّل من الترقّب والدهشة لعدم وجود لآلئ إلى الفهم والإعجاب بقيمة الدفتر',
          'شعر بالغضب في البداية ثم قرر ترك القراءة والبحث عن عمل آخر',
          'ظل غير مقتنع بأهمية الدفتر وطلب من جده استبداله بكنز حقيقي',
          'كان حزينًا طوال الوقت لأن البوصلة كانت قديمة ولا تعمل',
        ]),
        correct_answer: 'تحوّل من الترقّب والدهشة لعدم وجود لآلئ إلى الفهم والإعجاب بقيمة الدفتر',
        model_answer: '',
        feedback_explanation:
          'تحليل رائع لتطوّر الشخصية! في البداية توقّع راشد وجود لآلئ مادية، لكنه بعد حوار جده أدرك القيمة الحقيقية وبادر بإنشاء دفتره الخاص.',
        feedback_focus: 'تتبّع مشاعر راشد في الفقرة الثالثة ثم قارنها بالفقرة الخامسة والسادسة.',
        skill_tag: 'تحليل شخصية',
        difficulty: 'متوسط',
        is_active: 1,
      },
      {
        story_id: story1.id,
        order_index: 4,
        question_type: 'cause_effect',
        prompt: 'ما السبب الرئيس الذي جعل راشد ينشئ دفتر «بوصلة المعرفة» في نهاية القصة؟',
        options: JSON.stringify([
          'رغبته في تقليد أصدقائه في المدرسة',
          'طلب جده منه أن يكتب قصة عن البحر قبل السفر',
          'خوفه من ضياع الخرائط الورقية القديمة في المكتبة',
          'تأثره بتجربة جده وإدراكه أن القراءة تمنح الإنسان حكمة وتوجيهًا',
        ]),
        correct_answer: 'تأثره بتجربة جده وإدراكه أن القراءة تمنح الإنسان حكمة وتوجيهًا',
        model_answer: '',
        feedback_explanation:
          'ربط سليم بين السبب والنتيجة! اقتناع راشد برسالة جده حول أثر الكتب في قراراته دفعه فورًا إلى تطبيق الفكرة عمليًا.',
        feedback_focus: 'ابحث عن الدافع الداخلي الذي حوّل الفهم إلى سلوك عملي في الفقرة الأخيرة.',
        skill_tag: 'تحديد السبب والنتيجة',
        difficulty: 'متوسط',
        is_active: 1,
      },
      {
        story_id: story1.id,
        order_index: 5,
        question_type: 'real_life_link',
        prompt: 'سؤال تفكير وإبداع: لو أعددت لنفسك «بوصلة معرفة» خاصة بك في الصف الخامس، فما العادة القرائية التي ستبدأ بها؟ ولماذا؟',
        options: JSON.stringify([]),
        correct_answer: '',
        model_answer:
          'سأخصص عشرين دقيقة يوميًا لقراءة قصة هادفة وتدوين ثلاث كلمات جديدة وفكرة مستفادة في دفتر خاص، لأن الاستمرار اليومي ينمّي لغتي ويوسّع تفكيري.',
        feedback_explanation:
          'إجابة موفقة! ربطك بين فكرة القصة وحياتك اليومية وتحديد سبب واضح يظهر نضجًا قرائيًا جميلًا.',
        feedback_focus: 'اذكر عادة قرائية محددة وقابلة للتطبيق، مع توضيح السبب الذي يجعلها مفيدة لك.',
        skill_tag: 'الربط بالحياة الواقعية',
        difficulty: 'متقدم',
        is_active: 1,
      },
    ]);

    const [story2] = await db
      .insert(stories)
      .values({
        grade_id: g5.id,
        passport_id: insertedPassports[0].id,
        slot_number: 2,
        title: 'جسر الورق والحلم الكبير',
        author: 'فريق اللغة العربية بمدرسة الصدارة',
        genre: 'قصة واقعية ملهمة',
        difficulty: 'مبتدئ',
        summary_brief: 'تحوّل سلمى ركنًا منسيًا في حيّها إلى مكتبة تبادل مجتمعية، وتكتشف كيف تصنع المبادرة الصغيرة أثرًا كبيرًا.',
        cover_image: '',
        target_skills: JSON.stringify(['تحديد الفكرة الفرعية', 'تحليل المواقف', 'إبداء الرأي وتبريره', 'القيم المستفادة']),
        estimated_minutes: 5,
        paragraphs: JSON.stringify([
          'لاحظت سلمى، الطالبة في الصف الخامس، أن كثيرًا من القصص التي تقرؤها تبقى صامتة على الرفوف بعد انتهائها منها، بينما يبحث بعض أطفال الحي عن كتب جديدة تناسب أعمارهم.',
          'راودتها فكرة أن تصنع صندوقًا خشبيًا أنيقًا في ساحة الحديقة المجاورة وتكتب عليه: «اقرأ كتابًا وضع كتابًا»، لكنها ترددت قليلًا حين قال لها أحد زملائها: «لن يهتم أحد بكتب مستعملة في زمن الهواتف الذكية».',
          'لم تستسلم سلمى لذلك الإحباط، بل شاورت والدتها ومعلمتها في المدرسة، فرتّبت خمسة عشر كتابًا نظيفًا وأضافت داخل كل كتاب بطاقة صغيرة تضم سؤالًا مشوّقًا للقارئ التالي.',
          'بعد أسبوعين فقط، امتلأ الصندوق بعشرين كتابًا جديدًا، وبدأت الأسر تتبادل التوصيات حول أجمل القصص، وتحوّل الركن الهادئ إلى ملتقى أسبوعي لمناقشة الأفكار والملخصات.',
          'أدرك الزميل الذي شكك في الفكرة أن الشغف الصادق والعمل المنظم قادران على بناء جسور من المعرفة بين الناس، فكان أول المتطوعين لتنظيم الكتب كل جمعة.',
        ]),
        key_vocab: JSON.stringify([
          { word: 'راودتها', meaning: 'خطرت ببالها وترددت في نفسها فكرة ما' },
          { word: 'ملتقى', meaning: 'مكان يجتمع فيه الناس لتبادل الحديث والفائدة' },
          { word: 'المبادرة', meaning: 'السَّبْق إلى عمل مفيد وإيجابي دون انتظار الآخرين' },
        ]),
        story_mode: 'traditional',
        status: 'published',
      })
      .returning({ id: stories.id });

    await db.insert(questions).values([
      {
        story_id: story2.id,
        order_index: 1,
        question_type: 'main_idea',
        prompt: 'ما المشكلة التي لاحظتها سلمى في بداية القصة وحاولت معالجتها؟',
        options: JSON.stringify([
          'ازدحام الحديقة بالأطفال وقت المساء',
          'بقاء الكتب المقروءة دون تداول مع حاجة أطفال آخرين إليها',
          'ارتفاع أسعار الأقلام والدفاتر في مكتبة المدرسة',
          'عدم وجود مقاعد للجلوس في ساحة الحي',
        ]),
        correct_answer: 'بقاء الكتب المقروءة دون تداول مع حاجة أطفال آخرين إليها',
        model_answer: '',
        feedback_explanation: 'رائع! تحديد المشكلة من الفقرة الأولى هو المفتاح لفهم سبب المبادرة التي أطلقتها سلمى.',
        feedback_focus: 'راجع الفقرة الأولى لتتذكر الملاحظة التي دفعت سلمى للتفكير.',
        skill_tag: 'تحديد الفكرة الرئيسة',
        difficulty: 'مبتدئ',
        is_active: 1,
      },
      {
        story_id: story2.id,
        order_index: 2,
        question_type: 'interpret_stance',
        prompt: 'لماذا أضافت سلمى بطاقة تضم سؤالًا مشوقًا داخل كل كتاب وضعته في الصندوق؟',
        options: JSON.stringify([
          'لتشجيع القارئ التالي على التفاعل والتفكير فيما يقرؤه',
          'لتحديد سعر الكتاب قبل استعارته',
          'لتذكر عدد صفحات الكتاب عند إعادته',
          'لمنع الأطفال الصغار من فتح الصندوق',
        ]),
        correct_answer: 'لتشجيع القارئ التالي على التفاعل والتفكير فيما يقرؤه',
        model_answer: '',
        feedback_explanation: 'تفسير ممتاز! البطاقة التفاعلية حوّلت القراءة من نشاط صامت إلى حوار ممتع بين القراء.',
        feedback_focus: 'فكر في أثر السؤال المشوق على من يفتح الكتاب لأول مرة.',
        skill_tag: 'تفسير موقف',
        difficulty: 'متوسط',
        is_active: 1,
      },
      {
        story_id: story2.id,
        order_index: 3,
        question_type: 'cause_effect',
        prompt: 'ما الذي غيّر رأي زميل سلمى الذي شكك في نجاح الفكرة؟',
        options: JSON.stringify([
          'طلب المعلمة منه أن يشارك رغماً عنه',
          'رؤيته لإقبال الأسر والأطفال وتبادلهم الكتب والحوار حولها',
          'حصوله على جائزة مالية من إدارة الحديقة',
          'إغلاق الهواتف الذكية في الحي لمدة أسبوع',
        ]),
        correct_answer: 'رؤيته لإقبال الأسر والأطفال وتبادلهم الكتب والحوار حولها',
        model_answer: '',
        feedback_explanation: 'أحسنت! النجاح العملي على أرض الواقع أقنع الزميل بأن الشغف والتنظيم يصنعان أثرًا حقيقيًا.',
        feedback_focus: 'ارجع إلى الفقرتين الرابعة والخامسة لتلاحظ كيف تغيّر موقفه.',
        skill_tag: 'تحديد السبب والنتيجة',
        difficulty: 'متوسط',
        is_active: 1,
      },
      {
        story_id: story2.id,
        order_index: 4,
        question_type: 'value_learned',
        prompt: 'أي قيمة تربوية تبرز بشكل أوضح في تصرف سلمى؟',
        options: JSON.stringify([
          'المنافسة الفردية وإخفاء المعرفة',
          'التسرع في الحكم على قدرات الآخرين',
          'المبادرة الإيجابية والمثابرة رغم التشكيك',
          'الاعتماد الكلي على الآخرين في تنفيذ الأفكار',
        ]),
        correct_answer: 'المبادرة الإيجابية والمثابرة رغم التشكيك',
        model_answer: '',
        feedback_explanation: 'اختيار موفق! لم تتوقف سلمى عند أول كلمة إحباط، بل استشارت وخططت ونفذت.',
        feedback_focus: 'لاحظ كيف تعاملت سلمى مع عبارة التثبيط في الفقرتين الثانية والثالثة.',
        skill_tag: 'تحديد قيمة مستفادة',
        difficulty: 'متوسط',
        is_active: 1,
      },
      {
        story_id: story2.id,
        order_index: 5,
        question_type: 'justify_opinion',
        prompt: 'سؤال رأي وتبرير: برأيك، ما العنصر الأهم الذي أنجح مبادرة سلمى؟ برر إجابتك بمثال من القصة.',
        options: JSON.stringify([]),
        correct_answer: '',
        model_answer:
          'أرى أن الاستشارة والتنظيم هما سر النجاح؛ لأنها شاورت والدتها ومعلمتها وجهّزت الكتب ببطاقات مشوقة بدل الاكتفاء بفكرة عابرة.',
        feedback_explanation: 'إجابة ذكية! تبرير الرأي بدليل واضح من القصة يرفع مستوى تحليلك القرائي.',
        feedback_focus: 'اذكر رأيك بوضوح ثم ادعمه بتصرف محدد قامت به سلمى في القصة.',
        skill_tag: 'إبداء الرأي وتبريره',
        difficulty: 'متقدم',
        is_active: 1,
      },
    ]);

    const draftStories: Array<typeof stories.$inferInsert> = [];
    for (let pIdx = 0; pIdx < insertedPassports.length; pIdx++) {
      const pid = insertedPassports[pIdx].id;
      const startSlot = pIdx === 0 ? 3 : 1;
      for (let slot = startSlot; slot <= 10; slot++) {
        draftStories.push({
          grade_id: g5.id,
          passport_id: pid,
          slot_number: slot,
          title: `قصة الجواز ${pIdx + 1} – الموقع ${slot} (مسودة للتحرير)`,
          author: 'يُحدّد من لوحة الإدارة',
          genre: 'قصة تربوية',
          difficulty: passportDefs[pIdx].difficulty,
          summary_brief: 'موقع مهيأ لإضافة قصة جديدة وأسئلتها ومفرداتها مباشرة من لوحة الإدارة دون الحاجة لتعديل الكود.',
          cover_image: '',
          target_skills: JSON.stringify(passportDefs[pIdx].target_skills.slice(0, 3)),
          estimated_minutes: 5,
          paragraphs: JSON.stringify(['هذا الموقع مخصص لإضافة نص القصة من لوحة الإدارة عند تفعيلها ونشرها للطلبة.']),
          key_vocab: JSON.stringify([]),
          story_mode: 'traditional',
          status: 'draft',
        });
      }
    }
    if (draftStories.length > 0) {
      await db.insert(stories).values(draftStories);
    }
  }

  const [{ c: badgeCount }] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(badges);

  if (badgeCount === 0) {
    await db.insert(badges).values([
      {
        title: 'قارئ لا يستسلم',
        description: 'إتمام أول قصة كاملة بالقراءة والأسئلة والتلخيص',
        icon: 'flame',
        color: '#0F5132',
        criteria_type: 'stories_completed',
        criteria_value: 1,
        points_reward: 30,
        is_active: 1,
      },
      {
        title: 'صائد المفردات',
        description: 'إضافة 3 كلمات جديدة مع معانيها وجملها إلى كنز المفردات',
        icon: 'book-open',
        color: '#0369A1',
        criteria_type: 'vocab_count',
        criteria_value: 3,
        points_reward: 25,
        is_active: 1,
      },
      {
        title: 'المحلل الذكي',
        description: 'تحقيق نسبة عالية في أسئلة الفهم والتحليل',
        icon: 'brain',
        color: '#7C3AED',
        criteria_type: 'stories_completed',
        criteria_value: 2,
        points_reward: 40,
        is_active: 1,
      },
      {
        title: 'صاحب الرأي',
        description: 'التعبير عن الرأي وتبريره في الأسئلة المفتوحة',
        icon: 'message-square',
        color: '#B45309',
        criteria_type: 'summaries_submitted',
        criteria_value: 1,
        points_reward: 30,
        is_active: 1,
      },
      {
        title: 'ملخص مبدع',
        description: 'كتابة وتسليم 3 ملخصات متقنة بأسلوب الطالب الخاص',
        icon: 'pen-tool',
        color: '#0F766E',
        criteria_type: 'summaries_submitted',
        criteria_value: 3,
        points_reward: 50,
        is_active: 1,
      },
      {
        title: 'قارئ متواصل',
        description: 'إتمام 5 قصص في رحلة تحدي القراءة العربي',
        icon: 'sparkles',
        color: '#D97706',
        criteria_type: 'stories_completed',
        criteria_value: 5,
        points_reward: 60,
        is_active: 1,
      },
      {
        title: 'بطل الجواز',
        description: 'إكمال جميع القصص المنشورة في أحد الجوازات القرائية',
        icon: 'shield-check',
        color: '#1D4ED8',
        criteria_type: 'passport_completed',
        criteria_value: 1,
        points_reward: 100,
        is_active: 1,
      },
      {
        title: 'فارس القراءة',
        description: 'إتمام 10 قصص كاملة مع ملخصاتها وتقييماتها',
        icon: 'crown',
        color: '#B45309',
        criteria_type: 'stories_completed',
        criteria_value: 10,
        points_reward: 120,
        is_active: 1,
      },
      {
        title: 'مكتشف الأفكار',
        description: 'جمع 10 مفردات ثرية في كنز المفردات الشخصي',
        icon: 'compass',
        color: '#047857',
        criteria_type: 'vocab_count',
        criteria_value: 10,
        points_reward: 50,
        is_active: 1,
      },
      {
        title: 'ناقد متميز',
        description: 'الحصول على تقييم 17 من 20 فأكثر في أحد الملخصات',
        icon: 'award',
        color: '#9A3412',
        criteria_type: 'high_summary_score',
        criteria_value: 17,
        points_reward: 75,
        is_active: 1,
      },
    ]);
  }
}

async function seedHemamCornerData(): Promise<void> {
  const [{ c: existingHemam }] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(passports)
    .where(eq(passports.track, 'hemam'));

  if (existingHemam > 0) return;

  const [firstGrade] = await db
    .select({ id: grades.id })
    .from(grades)
    .limit(1);
  if (!firstGrade) return;

  const hemamPassports = [
    {
      title: 'جواز البداية المشرقة',
      color: '#B91C1C',
      icon: 'sun',
      description: 'قصص قصيرة ميسّرة تنمّي الثقة بالنفس وتفتح أبواب القراءة الممتعة خطوةً بخطوة.',
      difficulty: 'ميسّر 1',
      target_skills: ['الفكرة الرئيسة', 'المعنى الواضح', 'الثقة بالنفس'],
      order_index: 1,
      unlock_condition_min_stories: 0,
      reward_title: 'وسام النجم المشرق',
      summary_hints: ['اكتب في سطرين أو أكثر: عمّن تتحدث القصة؟ وما أجمل موقف فيها؟'],
      story: {
        title: 'نجمة الصف المضيئة',
        author: 'فريق اللغة العربية — ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        genre: 'قصة قصيرة ملهمة',
        summary_brief: 'قصة قصيرة عن الطالب سيف الذي يشارك زملاءه موهبته الجميلة في يوم القراءة المدرسي.',
        paragraphs: [
          'في صباحٍ مشرق، أعلنت المعلمة عن يوم القراءة والابتكار في الصف، وشجّعت جميع الطلبة على المشاركة معًا بروح الفريق.',
          'اختار سيف، وهو من طلاب الدعم الأكاديمي وأصحاب الهمم، أن يقرأ جملًا قصيرة بصوتٍ هادئ واضح، ثم عرض لوحة ملوّنة رسمها بيديه تعبّر عن حب الكتب.',
          'صفّق له زملاؤه بحرارة وفخر، وأدرك الجميع أن لكل طالب موهبة تضيء الصف، وأن النجاح يكبر عندما نعمل معًا.',
        ],
        vocab: [
          { word: 'مشرق', meaning: 'مضيء ومليء بالبهجة والأمل' },
          { word: 'موهبة', meaning: 'قدرة مميزة يبدع فيها الإنسان' },
        ],
        questions: [
          {
            type: 'main_idea',
            prompt: 'كيف شارك سيف مع زملائه في يوم القراءة والابتكار؟',
            options: [
              'قرأ جملًا قصيرة واضحة وعرض لوحة جميلة رسمها عن حب الكتب',
              'فضّل البقاء خارج الصف دون مشاركة',
              'اكتفى بمشاهدة زملائه فقط',
            ],
            correct: 'قرأ جملًا قصيرة واضحة وعرض لوحة جميلة رسمها عن حب الكتب',
            feedback: 'أحسنت! مشاركة سيف بقدر ما يحب ويبدع جعلته نجمًا مضيئًا بين زملائه.',
          },
          {
            type: 'value_learned',
            prompt: 'ما الرسالة الجميلة التي تعلّمها الصف في نهاية القصة؟',
            options: [
              'أنّ لكل طالب موهبة تضيء الصف والنجاح يكبر بالتعاون',
              'أنّ القراءة مخصصة لفريق واحد فقط',
              'أنّ الرسم لا يناسب يوم القراءة',
            ],
            correct: 'أنّ لكل طالب موهبة تضيء الصف والنجاح يكبر بالتعاون',
            feedback: 'رائع! جميع الطلبة شركاء مهمون في النجاح والإبداع.',
          },
        ],
      },
    },
    {
      title: 'جواز الصداقة والتعاون',
      color: '#0F5132',
      icon: 'heart',
      description: 'حكايات قصيرة دافئة عن الأخوّة والدمج الإيجابي والعمل المشترك بين الأقران.',
      difficulty: 'ميسّر 2',
      target_skills: ['التعاون', 'فهم المشاعر', 'ترتيب الحدث'],
      order_index: 2,
      unlock_condition_min_stories: 1,
      reward_title: 'وسام صديق الجميع',
      summary_hints: ['اذكر كيف تعاون الأصدقاء معًا وماذا صنعوا في نهاية القصة.'],
      story: {
        title: 'جسر الألوان في ساحة المدرسة',
        author: 'فريق اللغة العربية — ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        genre: 'قصة قصيرة اجتماعية',
        summary_brief: 'يتعاون أصدقاء الصف على رسم جدارية عن القراءة فيسهم كل طالب بلمسته الجميلة.',
        paragraphs: [
          'تجمع طلبة الصف في ساحة المدرسة ليزيّنوا ركن المكتبة بلوحة كبيرة بعنوان «معًا نقرأ ونرتقي».',
          'بادرت مريم بدعوة صديقتها نورة من ركن طلاب الدعم الأكاديمي وأصحاب الهمم لاختيار الألوان الدافئة وتنسيق الكلمات في قلب اللوحة.',
          'وعندما انتهوا، وقف الجميع مبتسمين أمام لوحتهم؛ فقد صارت أجمل لأن كل يدٍ في الصف وضعت فيها أثرًا صادقًا.',
        ],
        vocab: [
          { word: 'بادرت', meaning: 'تقدّمت بفرح وسرعة لعمل جميل' },
          { word: 'أثرًا', meaning: 'بصمة طيبة وعملًا يبقى أثره' },
        ],
        questions: [
          {
            type: 'main_idea',
            prompt: 'ماذا فعل طلبة الصف في ساحة المدرسة؟',
            options: [
              'تعاونوا معًا لتزيين ركن المكتبة بلوحة جميلة',
              'لعبوا الكرة بعيدًا عن المكتبة',
              'أغلقوا المكتبة طوال اليوم',
            ],
            correct: 'تعاونوا معًا لتزيين ركن المكتبة بلوحة جميلة',
            feedback: 'ممتاز! التعاون والعمل الجماعي يجمع القلوب في المدرسة.',
          },
          {
            type: 'value_learned',
            prompt: 'لماذا أصبحت اللوحة أجمل من غيرها؟',
            options: [
              'لأن جميع الأصدقاء شاركوا فيها بروح المحبة والتعاون',
              'لأنها كانت باللون الأسود فقط',
              'لأن طالبًا واحدًا عمل فيها وحده',
            ],
            correct: 'لأن جميع الأصدقاء شاركوا فيها بروح المحبة والتعاون',
            feedback: 'أحسنت! مشاركة الجميع تصنع عملًا متكاملًا ومفرحًا.',
          },
        ],
      },
    },
    {
      title: 'جواز الإرادة والأمل',
      color: '#0369A1',
      icon: 'sparkles',
      description: 'قصص قصيرة تعزّز العزيمة والإصرار وتحوّل التحديات الصغيرة إلى نجاحات مشرّفة.',
      difficulty: 'ميسّر 3',
      target_skills: ['اكتشاف العزيمة', 'السبب والنتيجة', 'التعبير الموجز'],
      order_index: 3,
      unlock_condition_min_stories: 1,
      reward_title: 'وسام صاحب الهمة',
      summary_hints: ['تحدث عن التحدي الذي واجهه البطل وكيف تغلّب عليه بالتشجيع.'],
      story: {
        title: 'خطوة واثقة نحو المنصة',
        author: 'فريق اللغة العربية — ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        genre: 'قصة قصيرة تحفيزية',
        summary_brief: 'يتدرب حمد بهدوء وثقة للمشاركة في إذاعة المدرسة الصباحية عن تحدي القراءة.',
        paragraphs: [
          'أراد حمد أن يشارك مع فريقه في الإذاعة الصباحية للحديث عن كتابه المفضل، لكنه شعر ببعض التردد في البداية.',
          'وقف معلمه وزميله بجانبه، وتدربوا معًا على قراءة ثلاث جمل جميلة بابتسامة وهدوء.',
          'وفي الصباح، تحدّث حمد أمام المدرسة بثقة عالية، فنال تصفيقًا كبيرًا وشعر أنه قادر على تحقيق الكثير.',
        ],
        vocab: [
          { word: 'التردد', meaning: 'الحيرة والقلق قبل بدء العمل' },
          { word: 'ثقة', meaning: 'إيمان الإنسان بقدرته على النجاح' },
        ],
        questions: [
          {
            type: 'cause_effect',
            prompt: 'ما الذي ساعد حمد على التحدث بثقة أمام المدرسة؟',
            options: [
              'التدريب الهادئ وتشجيع معلمه وزميله له',
              'ترك المشاركة في الإذاعة',
              'قراءة كتاب طويل في دقيقة واحدة',
            ],
            correct: 'التدريب الهادئ وتشجيع معلمه وزميله له',
            feedback: 'رائع! التشجيع والتدريب يحوّلان التردد إلى ثقة وفخر.',
          },
          {
            type: 'value_learned',
            prompt: 'بماذا شعر حمد بعد مشاركته في الإذاعة؟',
            options: [
              'بالفخر والثقة وأنه قادر على تحقيق الكثير',
              'بالرغبة في عدم القراءة مجددًا',
              'بالغضب من زملائه',
            ],
            correct: 'بالفخر والثقة وأنه قادر على تحقيق الكثير',
            feedback: 'أحسنت! كل خطوة شجاعة تفتح أمامنا آفاقًا جديدة.',
          },
        ],
      },
    },
    {
      title: 'جواز القيم الجميلة',
      color: '#94A3B8',
      icon: 'award',
      description: 'مواقف قصيرة لطيفة تبرز الكلمة الطيبة والامتنان واحترام كل صديق في المدرسة.',
      difficulty: 'ميسّر 4',
      target_skills: ['استخلاص القيمة', 'احترام الآخرين', 'الصياغة البسيطة'],
      order_index: 4,
      unlock_condition_min_stories: 1,
      reward_title: 'وسام القلب الطيب',
      summary_hints: ['ما التصرف اللطيف في القصة؟ وكيف أسعد الآخرين؟'],
      story: {
        title: 'رسالة شكر من القلب',
        author: 'فريق اللغة العربية — ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        genre: 'قصة قصيرة قيمية',
        summary_brief: 'تكتب علياء بطاقة شكر لصديقتها ومعلمتها فتسعد قلوب الجميع في الفصل.',
        paragraphs: [
          'أنهت علياء قراءة قصة صغيرة عن اللطف، وفكرت في عمل جميل تُدخل به السرور على من حولها.',
          'أحضرت بطاقتين ملوّنتين وكتبت بخطها الجميل كلمات شكر صادقة لمعلمتها ولصديقتها التي تشاركها القراءة كل يوم.',
          'فرحت الصديقة كثيرًا بالبطاقة، وتعلّم الصف أن الكلمة الطيبة هدية بسيطة لكنها تصنع يومًا سعيدًا للجميع.',
        ],
        vocab: [
          { word: 'السرور', meaning: 'الفرح والسعادة في القلب' },
          { word: 'صادقة', meaning: 'نابعة من القلب بإخلاص' },
        ],
        questions: [
          {
            type: 'main_idea',
            prompt: 'ماذا كتبت علياء في البطاقتين الملونتين؟',
            options: [
              'كلمات شكر صادقة لمعلمتها وصديقتها',
              'أسماء كتب الرياضيات',
              'جدول الحصص الأسبوعي',
            ],
            correct: 'كلمات شكر صادقة لمعلمتها وصديقتها',
            feedback: 'إجابة جميلة! الشكر والتقدير يزيدان المحبة بين الأصدقاء.',
          },
          {
            type: 'value_learned',
            prompt: 'ما أثر الكلمة الطيبة كما ظهر في القصة؟',
            options: [
              'تصنع يومًا سعيدًا وتفرح قلوب الجميع',
              'لا تؤثر في أحد',
              'تُشعر الأصدقاء بالحزن',
            ],
            correct: 'تصنع يومًا سعيدًا وتفرح قلوب الجميع',
            feedback: 'ممتاز! الكلمة الطيبة نور يسعد القائل والسامع.',
          },
        ],
      },
    },
    {
      title: 'جواز الأبطال المبدعين',
      color: '#D97706',
      icon: 'trophy',
      description: 'المحطة الختامية لفرسان أصحاب الهمم للاحتفاء بإنجازهم وتكريمهم مع أقرانهم.',
      difficulty: 'دعم وأصحاب همم',
      target_skills: ['الاحتفاء بالإنجاز', 'التعبير الذاتي', 'روح البطولة'],
      order_index: 5,
      unlock_condition_min_stories: 1,
      reward_title: 'وسام فارس الهمة والصدارة',
      summary_hints: ['عبّر عن فخرك بإتمام رحلتك القرائية وما الكلمة أو القصة التي أحببتها أكثر.'],
      story: {
        title: 'وسام بطل الصدارة',
        author: 'فريق اللغة العربية — ركن طلاب الدعم الأكاديمي وأصحاب الهمم',
        genre: 'قصة قصيرة ختامية',
        summary_brief: 'يحتفل طلبة المدرسة معًا بتكريم أبطال القراءة ومنهم طلبة الدعم الأكاديمي وأصحاب الهمم بعد إتمام جوازاتهم.',
        paragraphs: [
          'في ختام مسابقة القراءة، اجتمع جميع طلبة المدرسة في حفل بهيج للاحتفاء بأبطال التحدي.',
          'تقدّم زايد مع زملائه لاستلام شهادة الإنجاز بعد أن أتمّ قصصه القصيرة بجد واجتهاد في ركن طلاب الدعم الأكاديمي وأصحاب الهمم.',
          'رفع زايد شهادته عاليًا وسط تصفيق أسرته وأصدقائه، وهو يبتسم فخورًا بدوره المهم في مدرسته الحبيبة.',
        ],
        vocab: [
          { word: 'بهيج', meaning: 'جميل ومليء بالفرح والاحتفال' },
          { word: 'اجتهاد', meaning: 'عمل متواصل بحب وإتقان' },
        ],
        questions: [
          {
            type: 'main_idea',
            prompt: 'لماذا احتفلت المدرسة بزايد وزملائه في نهاية المسابقة؟',
            options: [
              'لأنهم أتمّوا قصصهم وجوازاتهم القرائية بجد واجتهاد',
              'لأن المسابقة لم تبدأ بعد',
              'لأنهم سافروا خارج المدينة',
            ],
            correct: 'لأنهم أتمّوا قصصهم وجوازاتهم القرائية بجد واجتهاد',
            feedback: 'أحسنت! كل مجتهد له مكان كريم في منصة التكريم.',
          },
          {
            type: 'value_learned',
            prompt: 'بماذا شعر زايد عندما استلم شهادته مع زملائه؟',
            options: [
              'بالفخر والاعتزاز بدوره المهم في مدرسته',
              'بالملل والتعب',
              'بعدم الرغبة في القراءة',
            ],
            correct: 'بالفخر والاعتزاز بدوره المهم في مدرسته',
            feedback: 'مبارك لك! وأنت أيضًا بطل متميز وتستحق شهادة الإنجاز الكبرى.',
          },
        ],
      },
    },
  ];

  for (const p of hemamPassports) {
    const [insertedPassport] = await db
      .insert(passports)
      .values({
        grade_id: firstGrade.id,
        title: p.title,
        color: p.color,
        icon: p.icon,
        description: p.description,
        difficulty: p.difficulty,
        target_skills: JSON.stringify(p.target_skills),
        order_index: p.order_index,
        is_open: 1,
        unlock_condition_min_stories: p.unlock_condition_min_stories,
        reward_title: p.reward_title,
        summary_scaffolding_level: 1,
        summary_hints: JSON.stringify(p.summary_hints),
        track: 'hemam',
      })
      .returning({ id: passports.id });

    const [insertedStory] = await db
      .insert(stories)
      .values({
        grade_id: firstGrade.id,
        passport_id: insertedPassport.id,
        slot_number: 1,
        title: p.story.title,
        author: p.story.author,
        genre: p.story.genre,
        difficulty: p.difficulty,
        summary_brief: p.story.summary_brief,
        cover_image: '',
        target_skills: JSON.stringify(p.target_skills),
        estimated_minutes: 2,
        paragraphs: JSON.stringify(p.story.paragraphs),
        key_vocab: JSON.stringify(p.story.vocab),
        story_mode: 'traditional',
        status: 'published',
      })
      .returning({ id: stories.id });

    await db.insert(questions).values(
      p.story.questions.map((q, qIdx) => ({
        story_id: insertedStory.id,
        order_index: qIdx + 1,
        question_type: q.type,
        prompt: q.prompt,
        options: JSON.stringify(q.options),
        correct_answer: q.correct,
        model_answer: '',
        feedback_explanation: q.feedback,
        feedback_focus: '',
        skill_tag: p.target_skills[0] || 'الفهم القرائي',
        difficulty: 'ميسّر',
        is_active: 1,
      }))
    );

    const draftSlots: Array<typeof stories.$inferInsert> = [];
    for (let slot = 2; slot <= 5; slot++) {
      draftSlots.push({
        grade_id: firstGrade.id,
        passport_id: insertedPassport.id,
        slot_number: slot,
        title: `قصة قصيرة ميسّرة (${p.title}) – الموقع ${slot}`,
        author: 'فريق اللغة العربية',
        genre: 'قصة قصيرة ميسّرة',
        difficulty: p.difficulty,
        summary_brief: 'موقع مهيأ لإضافة قصة قصيرة تناسب طلبة أصحاب الهمم من لوحة الإدارة.',
        cover_image: '',
        target_skills: JSON.stringify(p.target_skills),
        estimated_minutes: 2,
        paragraphs: JSON.stringify(['هذا الموقع مخصص لإضافة قصة قصيرة ميسّرة من لوحة الإدارة.']),
        key_vocab: JSON.stringify([]),
        story_mode: 'traditional',
        status: 'draft',
      });
    }
    await db.insert(stories).values(draftSlots);
  }
}

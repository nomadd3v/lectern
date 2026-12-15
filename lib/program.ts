/**
 * The core programme at a glance: the public course overview (the client, 2026-08-10: a QR code to the
 * course overview was requested).
 *
 * Two levels of detail, both public: `summary` is the one-paragraph marketing
 * version for the landing-page cards, and `description` + `objectives` are the
 * syllabus copy.
 *
 * The authoritative course RECORDS live in the database, seeded by
 * scripts/seed-year1-courses.mjs; those additionally carry assignments, rubrics and
 * grade weights. This file is the public copy, because a marketing page cannot import
 * a .mjs seed script and the LMS course rows are drafts behind auth that RLS hides from
 * anonymous visitors. The seed script and the course rows are brought in line in a
 * separate step; until then, change both when a syllabus changes.
 *
 * Live classes begin in March 2027; until then only Recorded is offered, so
 * public copy leads with Recorded and names March 2027 only through LIVE_OPENS_NOTE below.
 */
export type ProgramCourse = {
  title: string;
  length: string;
  /** Short marketing paragraph — landing-page cards. */
  summary: string;
  /** Full syllabus description (markdown emphasis for book titles). */
  description: string;
  /** Syllabus objectives (markdown emphasis). */
  objectives: string[];
  texts: string[];
};

/** Same for every course. */
export const COURSE_LENGTH = "16 weeks, one new lesson a week";

/** Lead line for public pages: what a visitor can do today. */
export const START_TODAY_LINE = "Start today, Recorded, $175.";

/** How Live is described everywhere until it opens (lib/pricing.ts LIVE_OPENS_AT_DEFAULT). */
export const LIVE_OPENS_NOTE =
  "Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280.";

/** Course work and grading, the same for every course. */
export const COURSE_WORK: readonly string[] = [
  "Open-book midterm: 30%",
  "Open-book final: 40%",
  "Participation and absorption: 30%, given by your instructor, taking into account one 3-5 page paper, class discussion, and any optional quizzes and worksheets you complete",
  "70% overall to pass",
];

/** What the pace and the quizzes mean, in one sentence each, for pages that explain grading. */
export const COURSE_WORK_NOTE =
  "The reading is the only weekly homework. The paper has no separate grade. Quizzes and worksheets are optional and for your benefit; they are not graded, though your instructor may take them into account for participation.";

/** Exact attendance line: use verbatim. */
export const ATTENDANCE_RULE =
  "Attendance is expected every week: watch each week's recording, and once Live classes begin in March 2027, join in the room or on Zoom. A missed live class is made up by watching the recording. If you expect to miss more than three, talk to your instructor first.";

/** A diploma for finishing all five is intended but not yet named. Do not invent a name. */
export const DIPLOMA_LINE = "A diploma on completing all five core courses.";

/** Advisory, not a requirement. */
export const READING_ADVISORY =
  "No diploma is required. Some of the reading is advanced and may be difficult without a high-school reading level.";

export const CORE_PROGRAMME: ProgramCourse[] = [
  {
    title: "Hermeneutics",
    length: COURSE_LENGTH,
    summary:
      "Learn to understand and apply the Bible with precision and power, interpreting Scripture responsibly while depending on the Holy Spirit as its divine Author. Students write one 3-5 page paper and sit an open-book midterm and final.",
    description: `This 16-week course trains students to understand and apply the Bible with precision and power. Using Robertson McQuilkin's practical method as the primary guide and Craig Keener's *Spirit Hermeneutics* as the charismatic companion, we will learn to interpret Scripture responsibly while depending on the Holy Spirit as the divine Author and Illuminator, leaving students with a robust, Spirit-led hermeneutic ready for preaching, teaching, counseling, and missions.`,
    objectives: [
      "Master McQuilkin's step-by-step principles of interpretation.",
      "Embrace Keener's Pentecost-shaped, experiential approach to Scripture.",
      "Write one 3-5 page paper applying these principles to a passage.",
      "Experience the Holy Spirit guiding interpretation and application in community.",
    ],
    texts: [
      "Understanding and Applying the Bible — Robertson McQuilkin",
      "Spirit Hermeneutics — Craig S. Keener",
    ],
  },
  {
    title: "Homiletics",
    length: COURSE_LENGTH,
    summary:
      "Preach the Word with biblical fidelity, cultural relevance and Spirit-anointed power. Students master the heart, calling and craft of expository preaching, and leave able to preach both expositorily and topically in the local church.",
    description: `This 16-week course trains students to preach the Word with biblical fidelity, cultural relevance, and Spirit-anointed power. Using D. Martyn Lloyd-Jones' *Preaching and Preachers* and John Piper's *The Supremacy of God in Preaching* as the two texts, students will master the heart, calling, and craft of expository preaching. Students will leave equipped to preach effectively in the local church context, able to speak authoritatively both in an expository and topical manner, and be very diverse in their thinking as a confessional ecumenist.`,
    objectives: [
      "Master the principles of expository preaching and sermon construction from Lloyd-Jones and Piper.",
      "Develop God-centered, grace-filled sermons that connect ancient truth to today.",
      "Write one 3-5 page preaching-related paper.",
    ],
    texts: [
      "Preaching and Preachers — D. Martyn Lloyd-Jones",
      "The Supremacy of God in Preaching — John Piper",
    ],
  },
  {
    title: "Church History",
    length: COURSE_LENGTH,
    summary:
      "The story of the church from the apostolic era to today, with attention to its global expansion and the ongoing work of the Holy Spirit: doctrine, worship, mission and church life across cultures and centuries.",
    description: `This 16-week course surveys the history of the Christian church from the apostolic era to the present day, with special attention to its global expansion and the ongoing work of the Holy Spirit. Using *A Global Church History: The Great Tradition through Cultures, Continents and Centuries* by Steven Cone and Robert Rea as the core textbook, and *Pentecostalism as a Christian Mystical Tradition* by Daniel Castelo as the second text, students will explore the development of doctrine, worship, mission, and church life across cultures and centuries. This course emphasizes the global nature of Christianity and the charismatic/Pentecostal streams within it. Students will finish with a Spirit-empowered, historically grounded understanding of the church as a continuationist and confessional ecumenist community.`,
    objectives: [
      "Trace the major periods, movements, and figures in church history from the early church to the present.",
      "Understand the development of doctrine, worship, and mission in diverse cultural contexts.",
      "Appreciate the global expansion of Christianity and the role of Pentecostal/charismatic renewal.",
      "Integrate historical insight with a Spirit-empowered and ecumenical perspective for ministry today.",
      "Write one 3-5 page paper.",
    ],
    texts: [
      "A Global Church History: The Great Tradition through Cultures, Continents and Centuries — Steven Cone and Robert Rea",
      "Pentecostalism as a Christian Mystical Tradition — Daniel Castelo",
    ],
  },
  {
    title: "Old Testament Survey",
    length: COURSE_LENGTH,
    summary:
      "A comprehensive survey of the entire Old Testament (its history, literature and theology) read alongside its supernatural worldview. Students read the whole Old Testament during the course.",
    description: `This 16-week course provides a comprehensive survey of the entire Old Testament, exploring its historical, literary, and theological message with its core textbook being *A Survey of the Old Testament* by Andrew E. Hill and John Walton, which covers literary, historical, and theological issues throughout the Old Testament. The second text is *The Unseen Realm: Expanded Edition* by Michael Heiser, which unveils the supernatural worldview of the OT. Students will finish with a Spirit-empowered grasp of the OT as the foundation for Christ and the Church, and be very diverse in their thinking as a continuationist and confessional ecumenist.

**Bible reading requirement:** students will read the entire Old Testament during the course. The reading plan distributes the full canon across the 16 weeks so that every book is covered by the end of the course.`,
    objectives: [
      "Gain a thorough working knowledge of every major section and book of the Old Testament.",
      "Understand the OT's grand narrative, covenant themes, and supernatural worldview.",
      "Integrate Heiser's unseen-realm insights.",
      "Read the entire Old Testament during the course.",
      "Write one 3-5 page paper.",
    ],
    texts: [
      "A Survey of the Old Testament — Andrew E. Hill and John Walton",
      "The Unseen Realm: Expanded Edition — Michael S. Heiser",
      "The whole Old Testament, read during the course",
    ],
  },
  {
    title: "New Testament Survey",
    length: COURSE_LENGTH,
    summary:
      "A comprehensive survey of the entire New Testament in its first-century context, learning to recognise and remove the Western cultural assumptions that distort our reading. Students read all 27 books during the course.",
    description: `This 16-week course provides a comprehensive survey of the entire New Testament, exploring its historical, literary, and theological message with its core textbook being *The New Testament in Its World: An Introduction to the History, Literature, and Theology of the First Christians* by N.T. Wright and Michael F. Bird. The second text is *Misreading Scripture with Western Eyes: Removing Cultural Blinders to Better Understand the Bible* by E. Randolph Richards and Brandon J. O'Brien. Wright and Bird provide a robust historical, literary, and theological framework for the New Testament in its 1st-century context, while Richards and O'Brien help students recognize and remove Western cultural assumptions that can distort interpretation. Students will finish with a Spirit-empowered grasp of the New Testament as the fulfillment of the Old Testament and the foundation for Christ and the Church, and be very diverse in their thinking as a continuationist and confessional ecumenist.

**Bible reading requirement:** students will read the entire New Testament (all 27 books) during the course. The reading plan distributes the books so that every book is covered by the end of the course.`,
    objectives: [
      "Gain a thorough working knowledge of every book of the New Testament in its original historical and cultural context.",
      "Understand the NT's grand narrative, literary genres, and major theological themes (Kingdom of God, new covenant, justification, resurrection, etc.).",
      "Recognize and overcome common Western cultural blinders when reading Scripture.",
      "Integrate insights from Wright & Bird's comprehensive introduction and the cultural hermeneutics of Richards & O'Brien.",
      "Read the entire New Testament during the course.",
      "Write one 3-5 page paper.",
    ],
    texts: [
      "The New Testament in Its World — N.T. Wright and Michael F. Bird",
      "Misreading Scripture with Western Eyes — Richards and O'Brien",
    ],
  },
];

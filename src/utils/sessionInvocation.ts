export interface SessionDuaItem {
  id: string;
  arabic: string;
  transliteration: string;
  english: string;
  urdu: string;
  referenceEn: string;
  referenceUr: string;
}

export const SESSION_BISMILLAH = {
  arabic: 'بِسْمِ اللَّهِ الرَّحْمٰنِ الرَّحِيمِ',
  transliteration: 'Bismillāhi r-Raḥmāni r-Raḥīm',
  english: 'In the name of Allah, the Most Gracious, the Most Merciful.',
  urdu: 'اللہ کے نام سے شروع جو نہایت مہربان، رحم فرمانے والا ہے۔',
} as const;

export const SESSION_OPENING_DUAS: SessionDuaItem[] = [
  {
    id: 'musa_knowledge',
    arabic:
      'رَبِّ اشْرَحْ لِي صَدْرِي، وَيَسِّرْ لِي أَمْرِي، وَاحْلُلْ عُقْدَةً مِّن لِّسَانِي، يَفْقَهُوا قَوْلِي، رَبِّ زِدْنِي عِلْمًا',
    transliteration:
      "Rabbi shraḥ lī ṣadrī, wa yassir lī amrī, waḥlul ʿuqdatan min lisānī, yafqahū qawlī. Rabbi zidnī ʿilmā.",
    english:
      'My Lord, expand my chest for me, ease my task for me, and untie the knot from my tongue so they may understand my speech. My Lord, increase me in knowledge.',
    urdu:
      'اے میرے رب! میرا سینہ کھول دے، میرے لیے میرا کام آسان فرما دے، اور میری زبان کی گرہ کھول دے تاکہ لوگ میری بات سمجھ سکیں۔ اے میرے رب! میرے علم میں اضافہ فرما۔',
    referenceEn: 'Qur’an 20:25–28 · 20:114',
    referenceUr: 'القرآن — سورۃ طٰہٰ ٢٥–٢٨، ١١٤',
  },
  {
    id: 'beneficial_knowledge',
    arabic: 'اللَّهُمَّ انْفَعْنِي بِمَا عَلَّمْتَنِي، وَعَلِّمْنِي مَا يَنْفَعُنِي، وَزِدْنِي عِلْمًا',
    transliteration:
      "Allāhumma nfaʿnī bimā ʿallamtanī, wa ʿallimnī mā yanfaʿunī, wa zidnī ʿilmā.",
    english:
      'O Allah, benefit me with what You have taught me, teach me that which will benefit me, and increase me in knowledge.',
    urdu:
      'اے اللہ! جو علم تو نے مجھے عطا فرمایا ہے اس سے مجھے نفع پہنچا، مجھے وہ علم سکھا جو میرے لیے نفع بخش ہو، اور میرے علم میں اضافہ فرما۔',
    referenceEn: 'Jāmiʿ at-Tirmidhī 3599',
    referenceUr: 'جامع ترمذی ٣٥٩٩',
  },
];

export function formatOpeningInvocationPlainText(isUrdu: boolean): string {
  const heading = isUrdu ? 'آغازِ نشست — بسم اللہ اور دعا' : 'Opening Invocation — Bismillah & Dua';
  const lines: string[] = [
    heading,
    '',
    SESSION_BISMILLAH.arabic,
    isUrdu ? SESSION_BISMILLAH.urdu : SESSION_BISMILLAH.english,
    '',
  ];

  for (const dua of SESSION_OPENING_DUAS) {
    lines.push(dua.arabic);
    lines.push(isUrdu ? dua.urdu : dua.english);
    lines.push(`(${isUrdu ? dua.referenceUr : dua.referenceEn})`);
    lines.push('');
  }

  return lines.join('\n').trim();
}

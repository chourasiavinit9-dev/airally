/**
 * Multilingual localization templates and action/narrative formatters (`en`, `hi`, `bn`)
 * for deterministic daily protection plans.
 */
import { hasSensitiveHouseholdMember } from '../constants.ts';
import { indiaAqiCategoryLabel, indiaAqiToLevel, pm25ToIndiaAqi } from '../exposure.ts';
import type {
  AirQualitySnapshot,
  ExposureReceipt,
  HackEntry,
  HouseholdProfile,
  Language,
  PlanAction,
} from '../types.ts';

/** Returns localized medical/model disclaimers for the requested household language. */
export function getDisclaimers(lang: Language): string[] {
  if (lang === 'hi') {
    return [
      'यह चिकित्सा सलाह नहीं है। अनुमान मानक वायु-गुणवत्ता मॉडल पर आधारित हैं।',
      'सांस फूलने, सीने में दर्द, या तेज़ घरघराहट होने पर तुरंत डॉक्टर से मिलें।',
    ];
  }
  if (lang === 'bn') {
    return [
      'এটি কোনো চিকিৎসা পরামর্শ নয়। হিসাবগুলো সাধারণ বায়ু-দূষণ মডেলের ওপর ভিত্তি করে তৈরি।',
      'শ্বাসকষ্ট, বুকে ব্যথা বা তীব্র হাঁপানি হলে অবিলম্বে চিকিৎসকের পরামর্শ নিন।',
    ];
  }
  return [
    'Not medical advice. Exposure estimates are ranges based on published air-quality models, not clinical measurements.',
    'Seek medical care right away for breathlessness, chest pain, or severe wheeze.',
  ];
}

function pickLocalized(lang: Language, texts: Record<Language, string>): string {
  return texts[lang];
}

function buildSealAction(
  lang: Language,
  aq: AirQualitySnapshot,
  worstRange: string,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  const sealHack = findHack('close_windows_peak') ?? findHack('seal_door_gaps');
  return {
    id: 'act-seal',
    hackId: sealHack?.id ?? 'close_windows_peak',
    time: `Now & ${worstRange}`,
    title: pickLocalized(lang, {
      hi: 'खिड़कियाँ बंद रखें और दरवाज़े के नीचे गीला तौलिया लगाएँ',
      bn: 'জানালা বন্ধ রাখুন এবং দরজার ফাঁকে ভেজা তোয়ালে দিন',
      en: 'Keep exterior windows shut & seal bottom door gaps',
    }),
    why: pickLocalized(lang, {
      hi: `अभी PM2.5 ${aq.pm25} µg/m³ (AQI ${aq.aqi}) है; ठंडी हवा धुएँ को ज़मीन के पास रोक रही है।`,
      bn: `এখন PM2.5 ${aq.pm25} µg/m³ (AQI ${aq.aqi}); ঠান্ডা বাতাসে ধোঁয়া নিচে জমে আছে।`,
      en: `PM2.5 is ${aq.pm25} µg/m³ (AQI ${aq.aqi}) with slow ${aq.currentWeather.windKmh} km/h winds trapping smog outdoors.`,
    }),
    cost_tier: 'free',
    impact_range: sealHack?.pm25_reduction_range ?? '15% – 30% indoor drop',
    confidence: 'high',
    category: 'ventilation',
    isGeneralGuidance: false,
  };
}

function buildWindowAction(
  lang: Language,
  aq: AirQualitySnapshot,
  bestRange: string,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  const flushHack = findHack('midday_flush') ?? findHack('shift_outdoor_window');
  return {
    id: 'act-window',
    hackId: flushHack?.id ?? 'midday_flush',
    time: bestRange,
    title: pickLocalized(lang, {
      hi: `सिर्फ़ ${bestRange} में 20 मिनट क्रॉस-वेंटिलेशन और ज़रूरी काम करें`,
      bn: `শুধুমাত্র ${bestRange} সময়ে ২০ মিনিট জানালা খুলুন ও বাইরের কাজ সারুন`,
      en: `Open windows 20 min & shift errands to ${bestRange}`,
    }),
    why: pickLocalized(lang, {
      hi: `इस समय PM2.5 घटकर लगभग ${aq.bestWindow.avgPm25} µg/m³ रहने का अनुमान है।`,
      bn: `এই সময়ে PM2.5 কমে প্রায় ${aq.bestWindow.avgPm25} µg/m³ হতে পারে।`,
      en: `Afternoon mixing is today's cleanest window, averaging ${aq.bestWindow.avgPm25} µg/m³ vs ${aq.worstWindow.avgPm25} µg/m³ at peak.`,
    }),
    cost_tier: 'free',
    impact_range: '20% – 45% lower outdoor dose',
    confidence: 'medium',
    category: 'outdoor',
    isGeneralGuidance: false,
  };
}

function buildCookingAction(
  lang: Language,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  const cookHack = findHack('cook_ventilated');
  return {
    id: 'act-cooking',
    hackId: cookHack?.id ?? 'cook_ventilated',
    time: '8:00 AM · 1:00 PM · 8:00 PM',
    title: pickLocalized(lang, {
      hi: 'खाना बनाते समय रसोई का दरवाज़ा बंद रखें और अगरबत्ती/कॉइल न जलाएँ',
      bn: 'রান্নার সময় রান্নাঘরের দরজা বন্ধ রাখুন এবং ধূপ বা কয়েল জ্বালাবেন না',
      en: 'Isolate kitchen with exhaust while cooking & skip incense/coils',
    }),
    why: pickLocalized(lang, {
      hi: 'बंद कमरे में धुआँ और कॉइल घर के भीतर PM2.5 तेज़ी से बढ़ाते हैं।',
      bn: 'বদ্ধ ঘরে রান্নার ধোঁয়া ও মশার কয়েল দ্রুত PM2.5 বাড়িয়ে দেয়।',
      en: 'Cooking with lids and skipping indoor combustion avoids sharp indoor PM2.5 spikes while windows are closed.',
    }),
    cost_tier: 'free',
    impact_range: cookHack?.pm25_reduction_range ?? '40% – 65% lower cooking spike',
    confidence: 'high',
    category: 'cooking',
    isGeneralGuidance: false,
  };
}

function buildProtectionAction(
  profile: HouseholdProfile,
  lang: Language,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  if (profile.budgetTier !== '0') {
    const n95Hack = findHack('n95_fit_check');
    const schoolStr =
      profile.schoolRunHour !== null ? `${profile.schoolRunHour}:00 AM & 6:00 PM` : 'Commute hours';
    const enWhy =
      profile.commuteMode === 'two_wheeler'
        ? 'Two-wheeler riders breathe concentrated road soot; a sealed N95 cuts inhaled PM2.5 far more than cloth.'
        : 'A snug nose-bridge seal keeps fine smog particles out during peak morning and evening travel.';
    return {
      id: 'act-mask',
      hackId: n95Hack?.id ?? 'n95_fit_check',
      time: schoolStr,
      title: pickLocalized(lang, {
        hi: 'बाहर निकलते समय सही फिटिंग वाला N95/FFP2 मास्क पहनें (कपड़े का नहीं)',
        bn: 'বাইরে বের হলে ঠিকমতো ফিট হওয়া N95/FFP2 মাস্ক পরুন (কাপড়ের নয়)',
        en: 'Wear a snug N95/FFP2 respirator (not cloth) for commute & school run',
      }),
      why: pickLocalized(lang, {
        hi: 'सही सील वाला N95 कपड़े के मास्क की तुलना में कहीं अधिक महीन कण रोकता है।',
        bn: 'ভালোভাবে বসানো N95 কাপড়ের মাস্কের চেয়ে অনেক বেশি সূক্ষ্ম ধূলিকণা আটকায়।',
        en: enWhy,
      }),
      cost_tier: 'low',
      impact_range: n95Hack?.pm25_reduction_range ?? '65% – 88% outdoor PM2.5 cut',
      confidence: 'high',
      category: 'mask',
      isGeneralGuidance: false,
    };
  }

  const cleanRoomHack = findHack('create_clean_room');
  return {
    id: 'act-cleanroom',
    hackId: cleanRoomHack?.id ?? 'create_clean_room',
    time: 'All day (especially 6 PM – 10 AM)',
    title: pickLocalized(lang, {
      hi: 'बच्चों और बुज़ुर्गों के लिए एक सबसे सुरक्षित कमरा चुनें और गीला पोछा लगाएँ',
      bn: 'শিশু ও বয়স্কদের জন্য একটি নিরাপদ ঘর ঠিক করুন এবং ভেজা মুছুন',
      en: 'Designate one tight-sealed clean room & damp-mop instead of sweeping',
    }),
    why: pickLocalized(lang, {
      hi: 'सूखी झाड़ू धूल को फिर हवा में उड़ाती है; गीला पोछा Rs 0 में हवा साफ़ रखता है।',
      bn: 'শুকনো ঝাঁটা ধুলো বাতাসে ওড়ায়; ভেজা কাপড়ে মুছলে বিনা খরচে ধুলো কমে।',
      en: 'Keeping vulnerable family members in the tightest room and damp-mopping cuts indoor dust at Rs 0.',
    }),
    cost_tier: 'free',
    impact_range: cleanRoomHack?.pm25_reduction_range ?? '20% – 40% lower 24h dose',
    confidence: 'medium',
    category: 'vulnerable',
    isGeneralGuidance: false,
  };
}

function buildSensitiveMemberAction(
  budgetTier: HouseholdProfile['budgetTier'],
  lang: Language,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  const crHack = budgetTier === '5000' ? findHack('hepa_sizing') : findHack('diy_corsi_rosenthal');
  const fallbackFree = findHack('damp_mopping_only');
  const isZeroBudget = budgetTier === '0';
  const chosen = isZeroBudget ? fallbackFree : (crHack ?? fallbackFree);
  const titleKey = isZeroBudget
    ? {
        hi: 'बच्चों/अस्थमा सदस्यों का खेल घर के अंदर रखें और इनहेलर पास रखें',
        bn: 'শিশু ও অ্যাজমা রোগীদের খেলাধুলা ঘরের ভেতরে রাখুন ও ইনহেলার কাছে রাখুন',
        en: 'Keep kids & sensitive members indoors at dusk; keep reliever meds handy',
      }
    : {
        hi: 'बेडरूम में DIY बॉक्स-फ़ैन फ़िल्टर या HEPA प्यूरीफ़ायर चलाएँ',
        bn: 'শোয়ার ঘরে DIY বক্স-ফ্যান ফিল্টার বা HEPA পিউরিফায়ার চালান',
        en: 'Run a DIY box-fan MERV-13 filter or sized HEPA in the sleeping room',
      };

  return {
    id: 'act-vulnerable',
    hackId: chosen?.id ?? 'damp_mopping_only',
    time: 'Evening & Overnight',
    title: pickLocalized(lang, titleKey),
    why: pickLocalized(lang, {
      hi: 'शाम के समय PM2.5 फिर बढ़ता है, इसलिए रात में एक साफ़ कमरा सबसे ज़रूरी है।',
      bn: 'সন্ধ্যায় আবার PM2.5 বেড়ে যায়, তাই রাতে একটি পরিষ্কার ঘর সবচেয়ে জরুরি।',
      en: 'Sensitive lungs react strongly to overnight inversions; filtering one closed bedroom protects 8–10 hours of breathing.',
    }),
    cost_tier: chosen?.cost_tier ?? 'free',
    impact_range: chosen?.pm25_reduction_range ?? '42% – 66% indoor drop',
    confidence: 'medium',
    category: 'vulnerable',
    isGeneralGuidance: false,
  };
}

function buildCommuteAction(
  lang: Language,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  const transitHack = findHack('transit_over_twowheeler');
  return {
    id: 'act-commute',
    hackId: transitHack?.id ?? 'transit_over_twowheeler',
    time: 'Morning & Evening Commute',
    title: pickLocalized(lang, {
      hi: 'पीक समय में टू-व्हीलर की जगह बस/मेट्रो या कारपूल चुनें',
      bn: 'পিক আওয়ারে টু-হুইলারের বদলে বাস/মেট্রো বা কারপুল ব্যবহার করুন',
      en: 'Swap peak two-wheeler rides for bus, metro, or carpool where possible',
    }),
    why: pickLocalized(lang, {
      hi: 'इससे सड़क का धुआँ कम सांस में जाता है और इलाके का उत्सर्जन भी घटता है।',
      bn: 'এতে রাস্তার ধোঁয়া কম শ্বাসে যায় এবং পাড়ার দূষণও কমে।',
      en: 'Closed-cabin transit lowers breathing exposure at exhaust height and avoids adding morning soot.',
    }),
    cost_tier: 'free',
    impact_range: transitHack?.pm25_reduction_range ?? '15% – 35% lower commute dose',
    confidence: 'medium',
    category: 'commute',
    isGeneralGuidance: false,
  };
}

function buildTailoredAction(
  profile: HouseholdProfile,
  lang: Language,
  findHack: (id: string) => HackEntry | null,
): PlanAction {
  return hasSensitiveHouseholdMember(profile.members)
    ? buildSensitiveMemberAction(profile.budgetTier, lang, findHack)
    : buildCommuteAction(lang, findHack);
}

/** Builds up to 5 deterministic household protection actions ordered ₹0-first. */
export function buildRuleActions(
  profile: HouseholdProfile,
  aq: AirQualitySnapshot,
  hacks: HackEntry[],
  bestRange: string,
  worstRange: string,
): PlanAction[] {
  const lang = profile.language;
  const findHack = (id: string) => hacks.find((h) => h.id === id) ?? null;
  return [
    buildSealAction(lang, aq, worstRange, findHack),
    buildWindowAction(lang, aq, bestRange, findHack),
    buildCookingAction(lang, findHack),
    buildProtectionAction(profile, lang, findHack),
    buildTailoredAction(profile, lang, findHack),
  ];
}

/** Builds localized rule-based status headlines, why-it-matters copy, receipt summary, and next-day tip. */
export function buildPlanNarratives(params: {
  profile: HouseholdProfile;
  aq: AirQualitySnapshot;
  receipt: ExposureReceipt;
  bestRange: string;
  aqiStandard: 'india' | 'us';
}) {
  const { profile, aq, receipt, bestRange, aqiStandard } = params;
  const lang = profile.language;
  const isIndiaScale = aqiStandard === 'india';
  const displayAqi = isIndiaScale ? pm25ToIndiaAqi(aq.pm25) : aq.aqi;
  const displayLevel = isIndiaScale ? indiaAqiToLevel(displayAqi) : aq.level;
  const levelLabel = isIndiaScale
    ? indiaAqiCategoryLabel(displayAqi)
    : displayLevel.replace('_', ' ');
  const aqiPrefix = isIndiaScale ? `India AQI ${displayAqi}` : `AQI ${displayAqi}`;

  return {
    statusOneLine: pickLocalized(lang, {
      hi: `${aqiPrefix} (${levelLabel}) — PM2.5 ${aq.pm25} µg/m³। अभी खिड़कियाँ बंद रखें, दोपहर ${bestRange} सबसे बेहतर समय है।`,
      bn: `${aqiPrefix} (${levelLabel}) — PM2.5 ${aq.pm25} µg/m³। এখন জানালা বন্ধ রাখুন, দুপুর ${bestRange} সবচেয়ে নিরাপদ সময়।`,
      en: `${aqiPrefix} (${levelLabel}) at ${aq.pm25} µg/m³ PM2.5 — keep air sealed now; cleanest window is ${bestRange}.`,
    }),
    rightNow: pickLocalized(lang, {
      hi: `${profile.city} में अभी ${aq.pm25} µg/m³ PM2.5 और ${aq.currentWeather.windKmh} km/h हवा है। बाहर जाने से बचें या फिट N95 पहनें।`,
      bn: `${profile.city}-এ এখন PM2.5 ${aq.pm25} µg/m³ এবং বাতাস ${aq.currentWeather.windKmh} km/h। দরজা-জানালা বন্ধ রাখুন।`,
      en: `Current PM2.5 in ${profile.city} is ${aq.pm25} µg/m³ with ${aq.currentWeather.windKmh} km/h wind (${aq.currentWeather.inversionRisk} inversion risk).`,
    }),
    whyItMatters: pickLocalized(lang, {
      hi: `आज का औसत PM2.5 WHO 24-घंटे की सीमा (15 µg/m³) से ${receipt.whoMultipleBaseline}× अधिक है। सही समय पर खिड़की बंद और रसोई वेंटिलेशन से बड़ा फ़र्क पड़ता है।`,
      bn: `আজকের গড় এক্সপোজার WHO ২৪-ঘণ্টার সীমা (15 µg/m³)-এর ${receipt.whoMultipleBaseline}×। ঠিক সময়ে জানালা বন্ধ ও রান্নাঘরের ভেন্টিলেশন বড় পার্থক্য আনে।`,
      en: `Your usual routine today equals ${receipt.whoMultipleBaseline}× the WHO 24h guideline (15 µg/m³). Timing ventilation and cutting indoor smoke protect lungs without needing expensive gear.`,
    }),
    receiptSummary: pickLocalized(lang, {
      hi: `इस योजना से आपका अनुमानित दैनिक PM2.5 असर ${receipt.percentReduction.low}% से ${receipt.percentReduction.high}% (लगभग ${receipt.percentReduction.mid}%) तक कम हो सकता है। इससे आपका 24-घंटे का औसत ${receipt.baselineAvg24hPm25} µg/m³ से घटकर ${receipt.plannedAvg24hPm25.low}–${receipt.plannedAvg24hPm25.high} µg/m³ के बीच आ सकता है। ध्यान रखें कि यह एक मॉडल अनुमान है और घर की बनावट या हवा बदलने से वास्तविक असर अलग हो सकता है।`,
      bn: `এই পরিকল্পনা মানলে আপনার দৈনিক PM2.5 এক্সপোজার ${receipt.percentReduction.low}% থেকে ${receipt.percentReduction.high}% (মাঝারি ${receipt.percentReduction.mid}%) কমতে পারে। এতে ২৪-ঘণ্টার গড় ${receipt.baselineAvg24hPm25} µg/m³ থেকে নেমে ${receipt.plannedAvg24hPm25.low}–${receipt.plannedAvg24hPm25.high} µg/m³ হতে পারে। মনে রাখবেন এটি একটি মডেল হিসাব—ঘরের ফাঁকফোকর ও বাতাসের গতির ওপর আসল ফল নির্ভর করে।`,
      en: `Following today's plan could cut your family's PM2.5 exposure by ${receipt.percentReduction.low}% to ${receipt.percentReduction.high}% (mid estimate ${receipt.percentReduction.mid}%). That lowers your 24-hour average from ${receipt.baselineAvg24hPm25} µg/m³ down to ${receipt.plannedAvg24hPm25.low}–${receipt.plannedAvg24hPm25.high} µg/m³ compared with the 15 µg/m³ WHO guideline. Actual savings depend on how tightly windows seal and real street-level smoke near your home.`,
    }),
    tomorrowTip: pickLocalized(lang, {
      hi: 'कल सुबह 6 बजे से पहले मास्क दरवाज़े के पास रखें और खिड़की की दरारों के लिए फ़ोम टेप तैयार रखें।',
      bn: 'আগামীকাল সকাল ৬টার আগে দরজার পাশে N95 মাস্ক গুছিয়ে রাখুন এবং রান্নার আগে এগজস্ট চালু করুন।',
      en: 'Stage N95 masks by the front door tonight and run a quick damp mop before tomorrow morning’s inversion builds.',
    }),
  };
}

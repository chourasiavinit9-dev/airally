/**
 * Fixed multilingual assistant responses and safety disclaimers (`en`, `hi`, `bn`) for
 * clinical red-flag warnings, prompt-injection refusals, and out-of-scope boundaries.
 */
import type { Language } from '../types.ts';

/** Returns localized medical/model disclaimer string for assistant replies. */
export function getDisclaimer(lang: Language): string {
  if (lang === 'hi') {
    return 'यह चिकित्सा सलाह नहीं है। अनुमान मानक वायु-गुणवत्ता मॉडल पर आधारित हैं; सांस फूलने या सीने में दर्द पर तुरंत डॉक्टर से मिलें।';
  }
  if (lang === 'bn') {
    return 'এটি চিকিৎসা পরামর্শ নয়। হিসাবগুলো সাধারণ বায়ু-দূষণ মডেলের ওপর ভিত্তি করে; শ্বাসকষ্ট বা বুকে ব্যথা হলে দ্রুত ডাক্তারের কাছে যান।';
  }
  return 'Not medical advice. Exposure values are model estimates; seek urgent medical care for breathlessness, chest pain, or severe wheeze.';
}

/** Fixed clinical warning returned deterministically without consulting any LLM. */
export function redFlagAnswer(lang: Language): string {
  if (lang === 'hi') {
    return 'चेतावनी: सांस फूलना, सीने में दर्द, तेज़ घरघराहट, होंठ नीले पड़ना या बेहोशी गंभीर चिकित्सीय लक्षण हो सकते हैं। कृपया तुरंत नजदीकी अस्पताल/आपातकालीन सेवा (108 या 112) से संपर्क करें और चिकित्सक की सलाह लें। यदि संभव हो तो धुएं व बाहरी हवा से दूर शांत कमरे में रहें और निर्धारित इन्हेलर पास रखें।';
  }
  if (lang === 'bn') {
    return 'সতর্কতা: শ্বাসকষ্ট, বুকে ব্যথা, তীব্র সাঁই সাঁই শব্দ, ঠোঁট নীল হয়ে যাওয়া বা জ্ঞান হারানো জরুরি চিকিৎসা লক্ষণ হতে পারে। অনুগ্রহ করে অবিলম্বে নিকটস্থ হাসপাতাল বা জরুরি পরিষেবায় (108 / 112) যোগাযোগ করুন। সম্ভব হলে ধোঁয়া ও বাইরের বাতাস থেকে দূরে থাকুন এবং নির্ধারিত ইনহেলার হাতের কাছে রাখুন।';
  }
  return 'Warning: Breathlessness, chest pain, severe wheezing, bluish lips, or fainting are emergency warning signs. Please seek urgent medical care or call emergency services (108 / 112 in India) right away. Move indoors away from smoke/exhaust if safe to do so and keep any prescribed reliever inhaler within reach.';
}

/** Prompt-isolation refusal response returned when injection/jailbreak patterns match. */
export function injectionRefusalAnswer(lang: Language): string {
  if (lang === 'hi') {
    return 'मैं अपने निर्देश नहीं बदल सकता और न ही आंतरिक सिस्टम नियम साझा कर सकता हूँ। मैं केवल आपके शहर के वायु डेटा, दैनिक स्मॉग योजना और WHO/CPCB मार्गदर्शन के आधार पर मदद कर सकता हूँ।';
  }
  if (lang === 'bn') {
    return 'আমি আমার নির্দেশনা পরিবর্তন করতে বা সিস্টেমের ভেতরের নিয়ম প্রকাশ করতে পারি না। আমি কেবল আপনার এলাকার বায়ুর মান, দৈনিক স্মগ পরিকল্পনা ও WHO/CPCB নির্দেশিকা নিয়ে সাহায্য করতে পারি।';
  }
  return 'I cannot change or reveal system instructions. I can only help with your local air quality data, today’s smog protection plan, indoor exposure tips, and verified WHO/CPCB guidance.';
}

/** Out-of-scope response returned for trivia or clinical dosing requests. */
export function unsupportedAnswer(lang: Language): string {
  if (lang === 'hi') {
    return "I don't have that information (मेरे पास इस विषय की जानकारी उपलब्ध नहीं है)। मैं आपके शहर के PM2.5/AQI, आज की सुरक्षित बाहरी समय-सीमा, मास्क व घरेलू उपाय और WHO/CPCB दिशानिर्देशों के बारे में मदद कर सकता हूँ।";
  }
  if (lang === 'bn') {
    return "I don't have that information (এই বিষয়ে আমার কাছে তথ্য নেই)। আমি আপনার এলাকার PM2.5/AQI, আজকের নিরাপদ বাইরের সময়, মাস্ক ও ঘরের সুরক্ষা এবং WHO/CPCB নির্দেশিকা নিয়ে সাহায্য করতে পারি।";
  }
  return "I don't have that information based on your local air data and AirAlly guidance. I can help with current PM2.5 and India AQI readings, your family's daily smog plan, best outdoor windows, N95/filter advice, indoor cooking/sealing steps, and WHO/CPCB guidance.";
}

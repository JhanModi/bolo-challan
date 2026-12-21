// Default product list for a flour mill. Prices are SAMPLE values:
// the shop owner edits them in Settings, and every challan line stores
// the price at the time of sale, so changing a price never rewrites history.
//
// aliases: every way he (or the speech engine) might say or spell the item:
// Gujarati script, Gujlish (typed in English letters), Hindi and English, the
// village names (જાર for jowar, ઝભલું for a carry bag) and the spellings Chrome
// writes for them. Endings like નો/ની/નું are stripped before matching, so
// "જુવારનો" needs no entry of its own. tests/parser.test.js checks that no alias
// is taken by another item.

export const DEFAULT_CATALOG = [
  {
    id: 'wheat', gu: 'ઘઉંનો લોટ', en: 'Wheat atta', unit: 'kg', price: 42, hue: 38,
    aliases: ['ઘઉં', 'ઘઉ', 'ઘઉંનો લોટ', 'ઘવ', 'ગઉં', 'ગહું', 'ગેહું', 'ગેહૂં', 'આટો', 'રોટલી', 'ghau', 'ghaun', 'ghav', 'gehu', 'gehun', 'gahu',
      'wheat', 'atta', 'aata', 'chapati', 'rotli', 'roti', 'गेहूं', 'गेहूँ', 'आटा'],
  },
  {
    id: 'besan', gu: 'ચણાનો લોટ', en: 'Besan (gram flour)', unit: 'kg', price: 110, hue: 48,
    aliases: ['ચણા', 'ચણો', 'ચણાનો લોટ', 'બેસન', 'બેસણ', 'ભજીયા', 'ભજિયા', 'chana', 'channa', 'chano', 'chane', 'besan', 'gram', 'gram flour',
      'chickpea', 'bhajiya', 'bhajia', 'बेसन', 'चना'],
  },
  {
    id: 'bajri', gu: 'બાજરીનો લોટ', en: 'Bajri (pearl millet)', unit: 'kg', price: 45, hue: 90,
    aliases: ['બાજરી', 'બાજરો', 'બાજરા', 'બાજર', 'બાજરિયો', 'bajri', 'bajra', 'bajro', 'bajari', 'bajara', 'pearl millet', 'millet', 'बाजरा', 'बाजरी'],
  },
  {
    id: 'jowar', gu: 'જુવારનો લોટ', en: 'Jowar (sorghum)', unit: 'kg', price: 60, hue: 28,
    // જાર is what most of Saurashtra calls it; the rest are how people say it and
    // how the speech engine tends to write it
    aliases: ['જુવાર', 'જવાર', 'જાર', 'જારનો લોટ', 'જુઆર', 'જુવાળ', 'જોવાર', 'જોઆર', 'જ્વાર', 'જુવારી', 'જવારી', 'જોંધળા',
      'jowar', 'juvar', 'juwar', 'juar', 'jwar', 'jawar', 'jowari', 'jwari', 'jaar', 'jar', 'jondhla', 'jondhala',
      'sorghum', 'milo', 'ज्वार', 'जुवार', 'ज्वारी', 'जोवार'],
  },
  {
    id: 'makai', gu: 'મકાઈનો લોટ', en: 'Makai (maize)', unit: 'kg', price: 50, hue: 52,
    aliases: ['મકાઈ', 'મકાઇ', 'મકાય', 'મક્કા', 'મકઈ', 'makai', 'makka', 'maka', 'makki', 'maize', 'corn', 'मक्का', 'मक्की'],
  },
  {
    id: 'rice', gu: 'ચોખાનો લોટ', en: 'Rice flour', unit: 'kg', price: 55, hue: 200,
    aliases: ['ચોખા', 'ચોખો', 'ચાવલ', 'chokha', 'chokha no lot', 'chawal', 'chaval', 'rice', 'rice flour', 'चावल'],
  },
  {
    id: 'ragi', gu: 'રાગીનો લોટ', en: 'Ragi (nachni)', unit: 'kg', price: 80, hue: 12,
    aliases: ['રાગી', 'નાગલી', 'નાચણી', 'નાચની', 'ragi', 'nagli', 'nachni', 'nachani', 'finger millet', 'रागी', 'नाचणी'],
  },
  {
    id: 'multi', gu: 'મલ્ટીગ્રેન લોટ', en: 'Multigrain', unit: 'kg', price: 70, hue: 70,
    aliases: ['મલ્ટીગ્રેન', 'મલ્ટી', 'મિક્સ', 'મિક્ષ', 'multigrain', 'multi grain', 'multi', 'mix', 'mixed'],
  },
  {
    id: 'rava', gu: 'રવો', en: 'Rava (sooji)', unit: 'kg', price: 55, hue: 44,
    aliases: ['રવો', 'રવા', 'સોજી', 'સુજી', 'rava', 'ravo', 'rawa', 'sooji', 'suji', 'semolina', 'सूजी', 'रवा'],
  },
  {
    id: 'maida', gu: 'મેંદો', en: 'Maida', unit: 'kg', price: 45, hue: 210,
    aliases: ['મેંદો', 'મેદો', 'મેંદા', 'મૈદા', 'maida', 'mendo', 'mendo lot', 'meda', 'refined flour', 'मैदा'],
  },
  {
    id: 'dhokla', gu: 'ઢોકળાનો લોટ', en: 'Dhokla flour', unit: 'kg', price: 90, hue: 56,
    aliases: ['ઢોકળા', 'ઢોકળાં', 'ઢોકળાનો', 'ઢોકળ', 'dhokla', 'dhokda', 'dhokra', 'dhokala', 'ढोकला'],
  },
  {
    id: 'handvo', gu: 'હાંડવાનો લોટ', en: 'Handvo flour', unit: 'kg', price: 90, hue: 24,
    aliases: ['હાંડવો', 'હાંડવા', 'હાંડવાનો', 'હાંડવ', 'handvo', 'handva', 'handwo', 'handavo'],
  },
  {
    id: 'grinding', gu: 'દળામણ', en: 'Grinding charge', unit: 'kg', price: 6, hue: 160, service: true,
    aliases: ['દળામણ', 'દળામણી', 'દળાવવું', 'દળાવવાનું', 'દળવાનું', 'દળવું', 'દળાઈ', 'પિસાઈ', 'પીસાઈ', 'પિસાવવું',
      'dalaman', 'dalaman charge', 'dalai', 'pisai', 'pisaai', 'grinding', 'grind', 'पिसाई'],
  },
  {
    id: 'bag', gu: 'થેલી', en: 'Carry bag', unit: 'pc', price: 10, hue: 0,
    aliases: ['થેલી', 'થેલો', 'થેલું', 'બેગ', 'ઝભલું', 'ઝભલા', 'કોથળી', 'theli', 'thelo', 'bag', 'carry bag', 'jhablu', 'kothli', 'thaili'],
  },
];

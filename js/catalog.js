// Default product list for a flour mill. Prices are SAMPLE values:
// the shop owner edits them in Settings, and every challan line stores
// the price at the time of sale, so changing a price never rewrites history.
//
// aliases: every way he (or the speech engine) might say or spell the item:
// Gujarati script, Gujlish (typed in English letters), Hindi and English.

export const DEFAULT_CATALOG = [
  {
    id: 'wheat', gu: 'ઘઉંનો લોટ', en: 'Wheat atta', unit: 'kg', price: 42, hue: 38,
    aliases: ['ઘઉં', 'ઘઉ', 'ઘઉંનો લોટ', 'ઘવ', 'આટો', 'ghau', 'ghaun', 'ghav', 'gehu', 'gehun', 'gahu', 'wheat', 'atta', 'aata', 'chapati'],
  },
  {
    id: 'besan', gu: 'ચણાનો લોટ', en: 'Besan (gram flour)', unit: 'kg', price: 110, hue: 48,
    aliases: ['ચણા', 'ચણો', 'ચણાનો લોટ', 'બેસન', 'chana', 'channa', 'chano', 'chane', 'besan', 'gram', 'gram flour', 'chickpea'],
  },
  {
    id: 'bajri', gu: 'બાજરીનો લોટ', en: 'Bajri (pearl millet)', unit: 'kg', price: 45, hue: 90,
    aliases: ['બાજરી', 'બાજરો', 'બાજરા', 'bajri', 'bajra', 'bajro', 'pearl millet', 'millet'],
  },
  {
    id: 'jowar', gu: 'જુવારનો લોટ', en: 'Jowar (sorghum)', unit: 'kg', price: 60, hue: 28,
    aliases: ['જુવાર', 'જવાર', 'jowar', 'juvar', 'jwar', 'jawar', 'sorghum'],
  },
  {
    id: 'makai', gu: 'મકાઈનો લોટ', en: 'Makai (maize)', unit: 'kg', price: 50, hue: 52,
    aliases: ['મકાઈ', 'મકાઇ', 'મકાય', 'makai', 'makka', 'maka', 'maize', 'corn'],
  },
  {
    id: 'rice', gu: 'ચોખાનો લોટ', en: 'Rice flour', unit: 'kg', price: 55, hue: 200,
    aliases: ['ચોખા', 'ચોખો', 'chokha', 'chokha no lot', 'chawal', 'rice', 'rice flour'],
  },
  {
    id: 'ragi', gu: 'રાગીનો લોટ', en: 'Ragi (nachni)', unit: 'kg', price: 80, hue: 12,
    aliases: ['રાગી', 'નાગલી', 'નાચણી', 'ragi', 'nagli', 'nachni', 'finger millet'],
  },
  {
    id: 'multi', gu: 'મલ્ટીગ્રેન લોટ', en: 'Multigrain', unit: 'kg', price: 70, hue: 70,
    aliases: ['મલ્ટીગ્રેન', 'મલ્ટી', 'મિક્સ', 'multigrain', 'multi grain', 'multi', 'mix'],
  },
  {
    id: 'rava', gu: 'રવો', en: 'Rava (sooji)', unit: 'kg', price: 55, hue: 44,
    aliases: ['રવો', 'રવા', 'સોજી', 'સુજી', 'rava', 'ravo', 'rawa', 'sooji', 'suji', 'semolina'],
  },
  {
    id: 'maida', gu: 'મેંદો', en: 'Maida', unit: 'kg', price: 45, hue: 210,
    aliases: ['મેંદો', 'મેદો', 'મેંદા', 'maida', 'mendo', 'mendo lot', 'refined flour'],
  },
  {
    id: 'dhokla', gu: 'ઢોકળાનો લોટ', en: 'Dhokla flour', unit: 'kg', price: 90, hue: 56,
    aliases: ['ઢોકળા', 'ઢોકળાં', 'ઢોકળાનો', 'dhokla', 'dhokda', 'dhokra'],
  },
  {
    id: 'handvo', gu: 'હાંડવાનો લોટ', en: 'Handvo flour', unit: 'kg', price: 90, hue: 24,
    aliases: ['હાંડવો', 'હાંડવા', 'હાંડવાનો', 'handvo', 'handva', 'handwo'],
  },
  {
    id: 'grinding', gu: 'દળામણ', en: 'Grinding charge', unit: 'kg', price: 6, hue: 160, service: true,
    aliases: ['દળામણ', 'દળાવવું', 'દળાવવાનું', 'દળવાનું', 'પિસાઈ', 'dalaman', 'dalaman charge', 'pisai', 'grinding', 'grind'],
  },
  {
    id: 'bag', gu: 'થેલી', en: 'Carry bag', unit: 'pc', price: 10, hue: 0,
    aliases: ['થેલી', 'થેલો', 'બેગ', 'theli', 'thelo', 'bag', 'carry bag'],
  },
];

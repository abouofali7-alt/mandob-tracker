import { api } from './api';
import { 
  getGeocodingUrl, 
  getMapboxV6GeocodingUrl,
  getMapboxV6ReverseGeocodingUrl,
  getReverseGeocodingUrl
} from './mapboxConfig';

/**
 * Verified Egyptian Major Localities, Cities, Districts, and Landmarks
 * Coordinates: [longitude (lng), latitude (lat)] (WGS84)
 */

export const EGYPT_LOCALITIES = [
  // --- الجيزة و 6 أكتوبر والشيخ زايد ---
  { name: 'مدينة 6 أكتوبر', fullName: 'مدينة السادس من أكتوبر، محافظة الجيزة، مصر', keywords: ['6 اكتوبر', 'السادس من اكتوبر', 'اكتوبر', 'مدينة 6 اكتوبر', 'مدينة السادس من اكتوبر', 'october', '6th of october'], lng: 30.9409, lat: 29.9723, type: 'city' },
  { name: 'حدائق أكتوبر', fullName: 'حدائق أكتوبر، الجيزة، مصر', keywords: ['حدائق اكتوبر', 'حدائق 6 اكتوبر', 'hadayek october'], lng: 31.0550, lat: 29.9350, type: 'district' },
  { name: 'أكتوبر الجديدة', fullName: 'مدينة أكتوبر الجديدة، الجيزة، مصر', keywords: ['اكتوبر الجديدة', 'المنطقة الصناعية اكتوبر', 'صناعية 6 اكتوبر', 'new october'], lng: 30.8200, lat: 29.8800, type: 'city' },
  { name: 'مدينة الشيخ زايد', fullName: 'مدينة الشيخ زايد، محافظة الجيزة، مصر', keywords: ['الشيخ زايد', 'زايد', 'مدينة الشيخ زايد', 'sheikh zayed', 'zayed'], lng: 30.9880, lat: 30.0520, type: 'city' },
  { name: 'المهندسين', fullName: 'حي المهندسين، الجيزة، مصر', keywords: ['المهندسين', 'جامعة الدول', 'شارع السودان المهندسين', 'ميدان لبنان', 'mohandessin'], lng: 31.2000, lat: 30.0550, type: 'district' },
  { name: 'الدقي', fullName: 'حي الدقي، الجيزة، مصر', keywords: ['الدقي', 'ميدان الدقي', 'شارع التحرير الدقي', 'شارع مصدق', 'dokki'], lng: 31.2100, lat: 30.0380, type: 'district' },
  { name: 'العجوزة', fullName: 'حي العجوزة، الجيزة، مصر', keywords: ['العجوزة', 'شارع النيل العجوزة', 'agouza'], lng: 31.2150, lat: 30.0600, type: 'district' },
  { name: 'شارع فيصل', fullName: 'شارع الملك فيصل، الجيزة، مصر', keywords: ['فيصل', 'شارع فيصل', 'الملك فيصل', 'محطة العشرين فيصل', 'محطة حسن محمد فيصل', 'faisal'], lng: 31.1850, lat: 29.9980, type: 'street' },
  { name: 'شارع الهرم', fullName: 'شارع الأهرام (الهرم)، الجيزة، مصر', keywords: ['الهرم', 'شارع الهرم', 'الأهرام', 'محطة نصر الدين', 'محطة العريش', 'haram'], lng: 31.1750, lat: 29.9900, type: 'street' },
  { name: 'العمرانية', fullName: 'حي العمرانية، الجيزة، مصر', keywords: ['العمرانية', 'عمرانية غربية', 'عمرانية شرقية', 'omraniya'], lng: 31.1950, lat: 29.9950, type: 'district' },
  { name: 'الطالبية', fullName: 'حي الطالبية، فيصل والهرم، الجيزة، مصر', keywords: ['الطالبية', 'طالبية فيصل', 'طالبية هرم', 'talbiya'], lng: 31.1700, lat: 29.9980, type: 'district' },
  { name: 'بولاق الدكرور', fullName: 'بولاق الدكرور، الجيزة، مصر', keywords: ['بولاق الدكرور', 'صفط اللبن', 'bulaq dakrour'], lng: 31.1950, lat: 30.0300, type: 'district' },
  { name: 'إمبابة', fullName: 'حي إمبابة، الجيزة، مصر', keywords: ['إمبابة', 'امبابة', 'ميدان الكيت كات', 'مدينة العمال امبابة', 'imbaba'], lng: 31.2100, lat: 30.0750, type: 'district' },
  { name: 'الوراق', fullName: 'حي الوراق، الجيزة، مصر', keywords: ['الوراق', 'جزيرة الوراق', 'warraq'], lng: 31.2150, lat: 30.1100, type: 'district' },
  { name: 'أرض اللواء', fullName: 'أرض اللواء، الجيزة، مصر', keywords: ['ارض اللواء', 'ard el lewa'], lng: 31.1900, lat: 30.0450, type: 'district' },
  { name: 'الحوامدية', fullName: 'مدينة الحوامدية، الجيزة، مصر', keywords: ['الحوامدية', 'hawamdiya'], lng: 31.2600, lat: 29.8900, type: 'city' },
  { name: 'البدرشين', fullName: 'مركز البدرشين، الجيزة، مصر', keywords: ['البدرشين', 'ميت رهينة', 'badrashein'], lng: 31.2700, lat: 29.8100, type: 'city' },
  { name: 'كرداسة', fullName: 'مركز كرداسة، الجيزة، مصر', keywords: ['كرداسة', 'kerdasa'], lng: 31.1100, lat: 30.0300, type: 'city' },
  { name: 'أوسيم', fullName: 'مركز أوسيم، الجيزة، مصر', keywords: ['أوسيم', 'اوسيم', 'ossim'], lng: 31.1350, lat: 30.1250, type: 'city' },

  // --- القاهرة والقاهرة الجديدة والتجمعات ---
  { name: 'التجمع الخامس', fullName: 'التجمع الخامس، القاهرة الجديدة، مصر', keywords: ['التجمع الخامس', 'التجمع', 'شارع التسعين', 'التسعين الجنوبي', 'التسعين الشمالي', 'tagamoa', '5th settlement'], lng: 31.4229, lat: 29.9948, type: 'district' },
  { name: 'التجمع الأول', fullName: 'التجمع الأول، القاهرة الجديدة، مصر', keywords: ['التجمع الاول', 'الياسمين', 'البنفسج', 'النرجس', 'tagamoa awel'], lng: 31.4550, lat: 30.0650, type: 'district' },
  { name: 'التجمع الثالث', fullName: 'التجمع الثالث، القاهرة الجديدة، مصر', keywords: ['التجمع الثالث', 'المحمودية', 'القطامية', 'tagamoa thaleth'], lng: 31.3950, lat: 29.9800, type: 'district' },
  { name: 'مدينة الرحاب', fullName: 'مدينة الرحاب، القاهرة الجديدة، مصر', keywords: ['الرحاب', 'مدينة الرحاب', 'rehab'], lng: 31.4930, lat: 30.0600, type: 'city' },
  { name: 'مدينتي', fullName: 'مدينة مدينتي، القاهرة، مصر', keywords: ['مدينتي', 'madinaty'], lng: 31.6350, lat: 30.1000, type: 'city' },
  { name: 'مدينة الشروق', fullName: 'مدينة الشروق، القاهرة، مصر', keywords: ['الشروق', 'مدينة الشروق', 'shorouk'], lng: 31.6200, lat: 30.1300, type: 'city' },
  { name: 'مدينة بدر', fullName: 'مدينة بدر، القاهرة، مصر', keywords: ['بدر', 'مدينة بدر', 'الروبيكي', 'badr city'], lng: 31.7400, lat: 30.1400, type: 'city' },
  { name: 'العاصمة الإدارية', fullName: 'العاصمة الإدارية الجديدة، القاهرة، مصر', keywords: ['العاصمة الادارية', 'الحي الحكومي', 'الداون تاون العاصمة', 'new capital'], lng: 31.7500, lat: 30.0000, type: 'city' },
  { name: 'مدينة نصر', fullName: 'مدينة نصر، محافظة القاهرة، مصر', keywords: ['مدينة نصر', 'عباس العقاد', 'مكرم عبيد', 'مصطفى النحاس', 'الحي السابع', 'الحي الثامن', 'nasr city'], lng: 31.3418, lat: 30.0520, type: 'district' },
  { name: 'مصر الجديدة', fullName: 'مصر الجديدة (هليوبوليس)، القاهرة، مصر', keywords: ['مصر الجديدة', 'روكسي', 'الكوربة', 'الميرغني', 'الأهرام روكسي', 'heliopolis'], lng: 31.3250, lat: 30.0900, type: 'district' },
  { name: 'النزهة الجديدة', fullName: 'النزهة والنزهة الجديدة، القاهرة، مصر', keywords: ['النزهة', 'النزهة الجديدة', 'جوزيف تيتو', 'nozha'], lng: 31.3700, lat: 30.1200, type: 'district' },
  { name: 'المعادي', fullName: 'حي المعادي، محافظة القاهرة، مصر', keywords: ['المعادي', 'شارع 9 المعادي', 'دجلة المعادي', 'ميدان الحرية', 'maadi'], lng: 31.2600, lat: 29.9600, type: 'district' },
  { name: 'زهراء المعادي', fullName: 'زهراء المعادي، القاهرة، مصر', keywords: ['زهراء المعادي', 'كارفور المعادي', 'zahraa maadi'], lng: 31.3100, lat: 29.9700, type: 'district' },
  { name: 'المقطم', fullName: 'حي المقطم، محافظة القاهرة، مصر', keywords: ['المقطم', 'ميدان النافورة', 'شارع 9 المقطم', 'الهضبة الوسطى', 'mokattam'], lng: 31.3000, lat: 30.0100, type: 'district' },
  { name: 'الزمالك', fullName: 'حي الزمالك، محافظة القاهرة، مصر', keywords: ['الزمالك', 'جزيرة الزمالك', 'شارع 26 يوليو', 'zamalek'], lng: 31.2200, lat: 30.0600, type: 'district' },
  { name: 'وسط البلد', fullName: 'وسط البلد (ميدان التحرير)، القاهرة، مصر', keywords: ['وسط البلد', 'التحرير', 'طلعت حرب', 'باب اللوق', 'رمسيس', 'downtown cairo'], lng: 31.2357, lat: 30.0444, type: 'district' },
  { name: 'شبرا مصر', fullName: 'حي شبرا مصر، القاهرة، مصر', keywords: ['شبرا', 'شبرا مصر', 'شارع شبرا', 'دوران شبرا', 'shoubra'], lng: 31.2450, lat: 30.0800, type: 'district' },
  { name: 'شبرا الخيمة', fullName: 'شبرا الخيمة، محافظة القليوبية، مصر', keywords: ['شبرا الخيمة', 'بهتيم', 'مسطرد', 'ميدان المؤسسة', 'shoubra el kheima'], lng: 31.2600, lat: 30.1250, type: 'city' },
  { name: 'العباسية', fullName: 'حي العباسية، القاهرة، مصر', keywords: ['العباسية', 'ميدان العباسية', 'جامعة عين شمس', 'abbasiya'], lng: 31.2800, lat: 30.0650, type: 'district' },
  { name: 'حدائق القبة', fullName: 'حدائق القبة، القاهرة، مصر', keywords: ['حدائق القبة', 'سراي القبة', 'hadayek el qobba'], lng: 31.2900, lat: 30.0900, type: 'district' },
  { name: 'الزيتون', fullName: 'حي الزيتون، القاهرة، مصر', keywords: ['الزيتون', 'ميدان ابن سندر', 'حلمية الزيتون', 'zeitoun'], lng: 31.3100, lat: 30.1050, type: 'district' },
  { name: 'المطرية', fullName: 'حي المطرية، القاهرة، مصر', keywords: ['المطرية', 'ميدان المطرية', 'matariya'], lng: 31.3150, lat: 30.1250, type: 'district' },
  { name: 'عين شمس', fullName: 'حي عين شمس، القاهرة، مصر', keywords: ['عين شمس', 'أحمد عصمت', 'ain shams'], lng: 31.3300, lat: 30.1300, type: 'district' },
  { name: 'المرج', fullName: 'حي المرج، القاهرة، مصر', keywords: ['المرج', 'مؤسسة الزكاة', 'marg'], lng: 31.3400, lat: 30.1600, type: 'district' },
  { name: 'مدينة السلام', fullName: 'مدينة السلام، القاهرة، مصر', keywords: ['السلام', 'مدينة السلام', 'موقف العاشر السلام', 'salam'], lng: 31.4200, lat: 30.1650, type: 'district' },
  { name: 'حلوان', fullName: 'مدينة حلوان، القاهرة، مصر', keywords: ['حلوان', 'المعصرة', '15 مايو', 'helwan'], lng: 31.3300, lat: 29.8400, type: 'city' },
  { name: 'المعصرة', fullName: 'المعصرة وحلوان، القاهرة، مصر', keywords: ['المعصرة', 'maasara'], lng: 31.3000, lat: 29.8900, type: 'district' },
  { name: 'دار السلام', fullName: 'حي دار السلام، القاهرة، مصر', keywords: ['دار السلام', 'شارع الفيوم دار السلام', 'dar el salam'], lng: 31.2400, lat: 29.9850, type: 'district' },
  { name: 'البساتين', fullName: 'حي البساتين، القاهرة، مصر', keywords: ['البساتين', 'بساتين المعادي', 'basateen'], lng: 31.2700, lat: 29.9950, type: 'district' },
  { name: 'السيدة زينب', fullName: 'حي السيدة زينب، القاهرة، مصر', keywords: ['السيدة زينب', 'sayeda zeinab'], lng: 31.2400, lat: 30.0300, type: 'district' },
  { name: 'المنيل', fullName: 'المنيل (جزيرة الروضة)، القاهرة، مصر', keywords: ['المنيل', 'قصر العيني', 'manyal'], lng: 31.2280, lat: 30.0250, type: 'district' },

  // --- المدن الصناعية الكبرى والقليوبية والشرقية ---
  { name: 'مدينة العاشر من رمضان', fullName: 'مدينة العاشر من رمضان، محافظة الشرقية، مصر', keywords: ['العاشر من رمضان', 'العاشر', 'صناعية العاشر', '10th of ramadan', '10 ramadan'], lng: 31.7493, lat: 30.2900, type: 'city' },
  { name: 'مدينة العبور', fullName: 'مدينة العبور، محافظة القليوبية، مصر', keywords: ['العبور', 'مدينة العبور', 'سوق العبور', 'obour'], lng: 31.4800, lat: 30.2300, type: 'city' },
  { name: 'مدينة بنها', fullName: 'مدينة بنها، محافظة القليوبية، مصر', keywords: ['بنها', 'مدينة بنها', 'banha'], lng: 31.1800, lat: 30.4600, type: 'city' },
  { name: 'قليوب', fullName: 'مركز قليوب، محافظة القليوبية، مصر', keywords: ['قليوب', 'qalyoub'], lng: 31.2050, lat: 30.1800, type: 'city' },
  { name: 'الخانكة', fullName: 'مركز الخانكة، القليوبية، مصر', keywords: ['الخانكة', 'ابو زعبل', 'khanka'], lng: 31.3650, lat: 30.2100, type: 'city' },
  { name: 'الزقازيق', fullName: 'مدينة الزقازيق، محافظة الشرقية، مصر', keywords: ['الزقازيق', 'مدينة الزقازيق', 'zagazig'], lng: 31.5000, lat: 30.5800, type: 'city' },
  { name: 'بلبيس', fullName: 'مركز بلبيس، الشرقية، مصر', keywords: ['بلبيس', 'belbeis'], lng: 31.5600, lat: 30.4200, type: 'city' },
  { name: 'منيا القمح', fullName: 'منيا القمح، الشرقية، مصر', keywords: ['منيا القمح', 'minya el qamh'], lng: 31.3400, lat: 30.5100, type: 'city' },
  { name: 'فاقوس', fullName: 'مركز فاقوس، الشرقية، مصر', keywords: ['فاقوس', 'faqous'], lng: 31.8000, lat: 30.7300, type: 'city' },

  // --- الإسكندرية ومطروح والساحل الشمالي ---
  { name: 'الإسكندرية (سموحة)', fullName: 'حي سموحة، الإسكندرية، مصر', keywords: ['سموحة', 'سيدي جابر', 'جرين بلازا سموحة', 'smouha'], lng: 29.9350, lat: 31.2150, type: 'district' },
  { name: 'الإسكندرية (ميامي)', fullName: 'حي ميامي، المنتزه، الإسكندرية، مصر', keywords: ['ميامي', 'خالد بن الوليد ميامي', 'سيدي بشر', 'miami alex'], lng: 30.0050, lat: 31.2650, type: 'district' },
  { name: 'الإسكندرية (محطة الرمل)', fullName: 'محطة الرمل والمنشية، الإسكندرية، مصر', keywords: ['محطة الرمل', 'المنشية', 'بحري الاسكندرية', 'raml station'], lng: 29.9000, lat: 31.2000, type: 'district' },
  { name: 'الإسكندرية (العجمي)', fullName: 'العجمي والهانوفيل والبيطاش، الإسكندرية، مصر', keywords: ['العجمي', 'الهانوفيل', 'البيطاش', 'الدخيلة', 'agami'], lng: 29.7700, lat: 31.1150, type: 'district' },
  { name: 'مدينة برج العرب', fullName: 'مدينة برج العرب الجديدة، الإسكندرية، مصر', keywords: ['برج العرب', 'برج العرب الجديدة', 'صناعية برج العرب', 'borg el arab'], lng: 29.5800, lat: 30.9100, type: 'city' },
  { name: 'الساحل الشمالي', fullName: 'الساحل الشمالي ومارينا والعلمين، مصر', keywords: ['الساحل الشمالي', 'مارينا', 'العلمين', 'سيدي عبد الرحمن', 'north coast'], lng: 28.9500, lat: 30.8300, type: 'region' },
  { name: 'مرسى مطروح', fullName: 'مدينة مرسى مطروح، محافظة مطروح، مصر', keywords: ['مرسى مطروح', 'مطروح', 'marsa matrouh'], lng: 27.2400, lat: 31.3500, type: 'city' },

  // --- الدلتا ومدن القناة ---
  { name: 'مدينة طنطا', fullName: 'مدينة طنطا، محافظة الغربية، مصر', keywords: ['طنطا', 'ميدان المحطة طنطا', 'السيد البدوي', 'tanta'], lng: 31.0000, lat: 30.7900, type: 'city' },
  { name: 'المحلة الكبرى', fullName: 'مدينة المحلة الكبرى، الغربية، مصر', keywords: ['المحلة', 'المحلة الكبرى', 'mahalla'], lng: 31.1650, lat: 30.9700, type: 'city' },
  { name: 'المنصورة', fullName: 'مدينة المنصورة، محافظة الدقهلية، مصر', keywords: ['المنصورة', 'المشاية المنصورة', 'طلخا', 'mansoura'], lng: 31.3800, lat: 31.0400, type: 'city' },
  { name: 'ميت غمر', fullName: 'مركز ميت غمر، الدقهلية، مصر', keywords: ['ميت غمر', 'mit ghamr'], lng: 31.2550, lat: 30.7180, type: 'city' },
  { name: 'شبين الكوم', fullName: 'مدينة شبين الكوم، محافظة المنوفية، مصر', keywords: ['شبين الكوم', 'المنوفية', 'shebin el koom'], lng: 31.0100, lat: 30.5600, type: 'city' },
  { name: 'قويسنا', fullName: 'مركز قويسنا والمنطقة الصناعية، المنوفية، مصر', keywords: ['قويسنا', 'صناعية قويسنا', 'quesna'], lng: 31.1400, lat: 30.5200, type: 'city' },
  { name: 'مدينة السادات', fullName: 'مدينة السادات الصناعية، المنوفية، مصر', keywords: ['السادات', 'مدينة السادات', 'sadat city'], lng: 30.5300, lat: 30.3800, type: 'city' },
  { name: 'دمنهور', fullName: 'مدينة دمنهور، محافظة البحيرة، مصر', keywords: ['دمنهور', 'damanhour'], lng: 30.4700, lat: 31.0300, type: 'city' },
  { name: 'كفر الدوار', fullName: 'مدينة كفر الدوار، البحيرة، مصر', keywords: ['كفر الدوار', 'kafr el dawwar'], lng: 30.1300, lat: 31.1300, type: 'city' },
  { name: 'كفر الشيخ', fullName: 'مدينة كفر الشيخ، محافظة كفر الشيخ، مصر', keywords: ['كفر الشيخ', 'دسوق', 'kafr el sheikh'], lng: 30.9400, lat: 31.1100, type: 'city' },
  { name: 'دمياط', fullName: 'مدينة دمياط ودمياط الجديدة، مصر', keywords: ['دمياط', 'دمياط الجديدة', 'رأس البر', 'damietta'], lng: 31.8100, lat: 31.4200, type: 'city' },
  { name: 'بورسعيد', fullName: 'مدينة بورسعيد وبورفؤاد، مصر', keywords: ['بورسعيد', 'بورفؤاد', 'port said'], lng: 32.3000, lat: 31.2600, type: 'city' },
  { name: 'الإسماعيلية', fullName: 'مدينة الإسماعيلية، مصر', keywords: ['الإسماعيلية', 'الاسماعيلية', 'فايد', 'ismailia'], lng: 32.2700, lat: 30.6000, type: 'city' },
  { name: 'السويس', fullName: 'مدينة السويس والعين السخنة، مصر', keywords: ['السويس', 'العين السخنة', 'الأربعين', 'suez', 'sokhna'], lng: 32.5500, lat: 29.9700, type: 'city' },

  // --- الصعيد والبحر الأحمر وسيناء ---
  { name: 'بني سويف', fullName: 'مدينة بني سويف، مصر', keywords: ['بني سويف', 'بني سويف الجديدة', 'beni suef'], lng: 31.0900, lat: 29.0700, type: 'city' },
  { name: 'الفيوم', fullName: 'مدينة الفيوم، مصر', keywords: ['الفيوم', 'سنورس', 'fayoum'], lng: 30.8400, lat: 29.3100, type: 'city' },
  { name: 'المنيا', fullName: 'مدينة المنيا، مصر', keywords: ['المنيا', 'ملوي', 'المنيا الجديدة', 'minya'], lng: 30.7500, lat: 28.1100, type: 'city' },
  { name: 'أسيوط', fullName: 'مدينة أسيوط، مصر', keywords: ['أسيوط', 'اسيوط', 'أسيوط الجديدة', 'assiut'], lng: 31.1800, lat: 27.1800, type: 'city' },
  { name: 'سوهاج', fullName: 'مدينة سوهاج، مصر', keywords: ['سوهاج', 'سوهاج الجديدة', 'اخميم', 'sohag'], lng: 31.6900, lat: 26.5600, type: 'city' },
  { name: 'قنا', fullName: 'مدينة قنا، مصر', keywords: ['قنا', 'نجع حمادي', 'qena'], lng: 32.7200, lat: 26.1600, type: 'city' },
  { name: 'الأقصر', fullName: 'مدينة الأقصر، مصر', keywords: ['الأقصر', 'الاقصر', 'luxor'], lng: 32.6400, lat: 25.7000, type: 'city' },
  { name: 'أسوان', fullName: 'مدينة أسوان، مصر', keywords: ['أسوان', 'اسوان', 'aswan'], lng: 32.8900, lat: 24.0900, type: 'city' },
  { name: 'الغردقة', fullName: 'مدينة الغردقة، البحر الأحمر، مصر', keywords: ['الغردقة', 'الجونة', 'hurghada', 'gouna'], lng: 33.8100, lat: 27.2500, type: 'city' },
  { name: 'شرم الشيخ', fullName: 'مدينة شرم الشيخ، جنوب سيناء، مصر', keywords: ['شرم الشيخ', 'نعمة بيه', 'sharm el sheikh'], lng: 34.3300, lat: 27.9100, type: 'city' }
];

/**
 * Normalizes text for clean fuzzy comparison
 */
export function normalizeQuery(text) {
  if (!text) return '';
  const arabicNumerals = '٠١٢٣٤٥٦٧٨٩';
  let t = String(text).trim().toLowerCase();
  for (let i = 0; i < 10; i++) {
    t = t.split(arabicNumerals[i]).join(String(i));
  }
  return t
    .replace(/[أإآاٱ]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/[يىئ]/g, 'ي')
    .replace(/[ؤو]/g, 'و')
    .replace(/[ء]/g, '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[ـ]/g, '')
    .replace(/[^\w\s\u0600-\u06FF0-9]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips common business prefixes from the query (e.g. "فرع", "مخزن", "مستودع", "مكتب", "محل", "شركة", "شارع")
 */
export function stripBusinessPrefixes(query) {
  const norm = normalizeQuery(query);
  const prefixes = [
    'فرع', 'مخزن', 'مستودع', 'مكتب', 'محل', 'شركه', 'معرض', 
    'صيدليه', 'سوبر ماركت', 'توكيل', 'شارع', 'طريق', 'ميدان', 'مدينه', 'حي', 'منطقه'
  ];

  let cleaned = norm;
  for (const p of prefixes) {
    if (cleaned.startsWith(p + ' ')) {
      cleaned = cleaned.slice(p.length + 1).trim();
    }
  }
  return { originalNorm: norm, cleanedNorm: cleaned };
}

/**
 * Searches the curated Egyptian localities database
 * Returns ranked matches with verified coordinates
 */
export function searchEgyptianLocalities(query, limit = 5) {
  if (!query || query.trim().length < 2) return [];

  const { originalNorm, cleanedNorm } = stripBusinessPrefixes(query);
  const queryTokens = cleanedNorm.split(' ').filter(Boolean);

  const matched = [];

  for (const item of EGYPT_LOCALITIES) {
    const itemNorm = normalizeQuery(item.name);
    const fullNorm = normalizeQuery(item.fullName);
    const keywordsNorm = (item.keywords || []).map(k => normalizeQuery(k));

    let score = 0;

    // 1. Exact match on clean query
    if (itemNorm === cleanedNorm || keywordsNorm.includes(cleanedNorm)) {
      score = 1000;
    } else if (itemNorm.startsWith(cleanedNorm) || keywordsNorm.some(k => k.startsWith(cleanedNorm))) {
      score = 800;
    } else if (itemNorm.includes(cleanedNorm) || keywordsNorm.some(k => k.includes(cleanedNorm))) {
      score = 600;
    } else if (fullNorm.includes(cleanedNorm)) {
      score = 400;
    } else {
      // 2. Tokenized match (all tokens must match)
      let allMatch = true;
      for (const token of queryTokens) {
        if (!fullNorm.includes(token) && !keywordsNorm.some(k => k.includes(token))) {
          allMatch = false;
          break;
        }
      }
      if (allMatch && queryTokens.length > 0) {
        score = 300 + queryTokens.length * 10;
      }
    }

    if (score > 0) {
      matched.push({
        id: `eg-${item.name}`,
        name: item.name,
        fullName: item.fullName,
        lng: item.lng,
        lat: item.lat,
        score,
        isVerifiedLocal: true
      });
    }
  }

  // Sort descending by score
  matched.sort((a, b) => b.score - a.score);
  return matched.slice(0, limit);
}


/**
 * Unified Smart Geocoding for Egypt (Multi-Tier):
 * 1. Internal registered customers & branches (Instant, 100% precision)
 * 2. Curated Egyptian major localities & districts (Faisal, 6th of October, Sheikh Zayed, Tagamoa, etc.)
 * 3. Egyptian Commercial POIs (Shops, Malls, Pharmacies via Nominatim / Google Places)
 * 4. Mapbox Geocoding v6 Forward with country=eg, proximity bias, and autocomplete
 * @param {string} searchQuery
 * @param {number} limit
 * @param {number} proximityLng
 * @param {number} proximityLat
 * @returns {Promise<Array>}
 */
export async function geocodeEgyptianAddress(searchQuery, limit = 8, proximityLng, proximityLat) {
  if (!searchQuery || searchQuery.trim().length < 2) return [];

  const rawQ = searchQuery.trim();
  const { originalNorm, cleanedNorm } = stripBusinessPrefixes(rawQ);

  const proxStr = (proximityLng != null && proximityLat != null)
    ? `${proximityLng},${proximityLat}`
    : '31.2357,30.0444';

  const results = [];

  // Run all sources concurrently for maximum speed
  const [internalRes, localRes, mapboxRes] = await Promise.all([
    // A. Backend search (Internal Customers/Branches + POIs/Nominatim/Google)
    api.searchPlaces(rawQ, proximityLat, proximityLng).catch(() => ({ success: false, results: [] })),

    // B. Curated Egyptian Localities (6th of October, Sheikh Zayed, Tagamoa, Faisal, Haram, etc.)
    Promise.resolve(searchEgyptianLocalities(rawQ, 4)),

    // C. Mapbox Geocoding v6 Forward with country=eg, proximity, types, autocomplete
    (async () => {
      try {
        const qForMapbox = cleanedNorm.length >= 2 ? cleanedNorm : rawQ;
        const v6Url = getMapboxV6GeocodingUrl(qForMapbox, limit, proxStr);
        const res = await fetch(v6Url);
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.features) && data.features.length > 0) {
            return data.features.map(f => ({
              id: f.id || f.properties?.mapbox_id,
              name: f.properties?.name || f.properties?.feature_name || f.properties?.place_formatted,
              fullName: f.properties?.full_address || f.properties?.place_formatted || f.properties?.name,
              lng: f.geometry?.coordinates?.[0],
              lat: f.geometry?.coordinates?.[1],
              category: 'شارع / عنوان',
              isMapbox: true
            })).filter(x => x.lat && x.lng);
          }
        }

        // Fallback to v5 if v6 returns empty
        const v5Url = getGeocodingUrl(qForMapbox, limit, proxStr);
        const v5Res = await fetch(v5Url);
        if (v5Res.ok) {
          const v5Data = await v5Res.json();
          if (v5Data && Array.isArray(v5Data.features)) {
            return v5Data.features.map(f => ({
              id: f.id,
              name: f.text || f.place_name,
              fullName: f.place_name,
              lng: f.center[0],
              lat: f.center[1],
              category: 'شارع / عنوان',
              isMapbox: true
            }));
          }
        }
      } catch (e) {
        console.warn('Mapbox geocoding error:', e);
      }
      return [];
    })()
  ]);

  // 1. Add internal customer / branch results first (Priority 1)
  if (internalRes && Array.isArray(internalRes.results)) {
    internalRes.results.forEach(item => {
      results.push(item);
    });
  }

  // 2. Add verified local Egyptian cities and districts (Priority 2)
  if (Array.isArray(localRes)) {
    localRes.forEach(item => {
      const duplicate = results.some(r => Math.abs(r.lat - item.lat) < 0.005 && Math.abs(r.lng - item.lng) < 0.005);
      if (!duplicate) {
        results.push({
          ...item,
          category: 'مدينة / منطقة رئيسية',
          isVerifiedLocal: true
        });
      }
    });
  }

  // 3. Add Mapbox streets & addresses (Priority 3)
  if (Array.isArray(mapboxRes)) {
    mapboxRes.forEach(item => {
      const duplicate = results.some(r => Math.abs(r.lat - item.lat) < 0.003 && Math.abs(r.lng - item.lng) < 0.003);
      if (!duplicate) {
        results.push(item);
      }
    });
  }

  return results.slice(0, limit);
}

/**
 * Reverse Geocode Coordinates to detailed Egyptian Arabic address:
 * Tier 1: Mapbox Geocoding v6 Reverse
 * Tier 2: Mapbox Geocoding v5 Reverse
 * Tier 3: OpenStreetMap Nominatim Reverse
 * Tier 4: Closest Curated Egyptian Locality / District
 * @param {number} lat - Latitude
 * @param {number} lng - Longitude
 * @returns {Promise<{ address: string, placeName: string, city: string, governorate: string }>}
 */
export async function reverseGeocodeCoordinates(lat, lng) {
  if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) {
    return { address: '', placeName: '', city: '', governorate: '' };
  }

  const cleanLat = Number(Number(lat).toFixed(6));
  const cleanLng = Number(Number(lng).toFixed(6));

  // 1. Mapbox Geocoding v6 Reverse
  try {
    const v6Url = getMapboxV6ReverseGeocodingUrl(cleanLng, cleanLat);
    const res = await fetch(v6Url);
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.features) && data.features.length > 0) {
        const f = data.features[0];
        const props = f.properties || {};
        const ctx = props.context || {};
        
        const fullAddress = props.full_address || 
          (props.name ? `${props.name}، ${props.place_formatted || ''}` : props.place_formatted) || '';
        
        const placeName = props.name || ctx.place?.name || ctx.district?.name || ctx.locality?.name || '';
        const city = ctx.place?.name || ctx.district?.name || '';
        const governorate = ctx.region?.name || '';

        if (fullAddress.trim()) {
          return {
            address: fullAddress.trim(),
            placeName: placeName.trim(),
            city: city.trim(),
            governorate: governorate.trim()
          };
        }
      }
    }
  } catch (err) {
    console.warn('Mapbox v6 reverse geocode error:', err);
  }

  // 2. Mapbox Geocoding v5 Reverse Fallback
  try {
    const v5Url = getReverseGeocodingUrl(cleanLng, cleanLat);
    const res = await fetch(v5Url);
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.features) && data.features.length > 0) {
        const f = data.features[0];
        const fullAddress = f.place_name || '';
        const placeName = f.text || (fullAddress.split('،')[0] || fullAddress.split(',')[0]);
        if (fullAddress.trim()) {
          return {
            address: fullAddress.trim(),
            placeName: placeName.trim(),
            city: '',
            governorate: ''
          };
        }
      }
    }
  } catch (err) {
    console.warn('Mapbox v5 reverse geocode error:', err);
  }

  // 3. OpenStreetMap Nominatim Reverse Fallback
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${cleanLat}&lon=${cleanLng}&zoom=18&addressdetails=1&accept-language=ar`;
    const res = await fetch(nomUrl, {
      headers: { 'User-Agent': 'SalesRepsTracker/1.0' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.display_name) {
        const addr = data.address || {};
        const placeName = addr.amenity || addr.shop || addr.building || addr.road || addr.suburb || data.display_name.split('،')[0];
        return {
          address: data.display_name.trim(),
          placeName: String(placeName).trim(),
          city: addr.city || addr.town || addr.village || '',
          governorate: addr.state || ''
        };
      }
    }
  } catch (err) {
    console.warn('Nominatim reverse geocode error:', err);
  }

  // 4. Closest Curated Egyptian Locality Fallback
  let closestLoc = null;
  let minDistance = Infinity;
  for (const item of EGYPT_LOCALITIES) {
    const dLat = (item.lat - cleanLat) * 111; // ~km
    const dLng = (item.lng - cleanLng) * 111 * Math.cos(cleanLat * Math.PI / 180);
    const dist = Math.sqrt(dLat * dLat + dLng * dLng);
    if (dist < minDistance) {
      minDistance = dist;
      closestLoc = item;
    }
  }

  if (closestLoc && minDistance < 15) {
    return {
      address: `${closestLoc.fullName} (بالقرب من ${closestLoc.name})`,
      placeName: closestLoc.name,
      city: closestLoc.name,
      governorate: ''
    };
  }

  return {
    address: `موقع على الخريطة (${cleanLat.toFixed(4)}, ${cleanLng.toFixed(4)})`,
    placeName: `موقع محدد (${cleanLat.toFixed(3)}, ${cleanLng.toFixed(3)})`,
    city: '',
    governorate: ''
  };
}

/**
 * 100% offline English -> Kannada phonetic transliteration engine.
 *
 * Layer 1: Curated dictionary (~380+ common Karnataka personal names, surnames,
 *          honorifics, shop/business words, neighborhoods & descriptors).
 * Layer 2: Deterministic Baraha/ITRANS-inspired syllable-by-syllable phonetic
 *          parser with up to 3 natural orthographic variants (e.g. halant vs
 *          inherent vowel).
 * Layer 3: Always appends the literal English token last so mixed names
 *          (e.g. "Ward 4", "ABC") remain effortless.
 */

export interface TransliterationCandidate {
  value: string;
  label: string;
  source: "dictionary" | "phonetic" | "literal";
}

export const KANNADA_UNICODE_RE = /[\u0C80-\u0CFF]/;

/**
 * Normalize Kannada/Unicode strings to NFC and collapse redundant ASCII whitespace
 * while preserving ZWJ (U+200D) and ZWNJ (U+200C) inside Indic conjuncts.
 */
export function normalizeNfc(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\uFEFF/g, "")
    .replace(/[ \t\r\n]+/g, " ")
    .trim();
}

export function containsKannada(text: string): boolean {
  return KANNADA_UNICODE_RE.test(text);
}

/**
 * Curated offline dictionary of common Karnataka names, surnames, business/shop
 * identifiers, and places used in daily-collection ledgers.
 */
export const KANNADA_DICTIONARY: Readonly<Record<string, readonly string[]>> = {
  // Common male names
  ramesh: ["ರಮೇಶ್", "ರಮೇಶ", "ರಮೇಷ"],
  mahesh: ["ಮಹೇಶ್", "ಮಹೇಶ", "ಮಹೇಷ"],
  suresh: ["ಸುರೇಶ್", "ಸುರೇಶ", "ಸುರೇಷ"],
  rajesh: ["ರಾಜೇಶ್", "ರಾಜೇಶ", "ರಾಜೇಷ"],
  ganesh: ["ಗಣೇಶ್", "ಗಣೇಶ", "ಗಣೇಷ"],
  dinesh: ["ದಿನೇಶ್", "ದಿನೇಶ"],
  umesh: ["ಉಮೇಶ್", "ಉಮೇಶ"],
  lokesh: ["ಲೋಕೇಶ್", "ಲೋಕೇಶ"],
  rakesh: ["ರಾಕೇಶ್", "ರಾಕೇಶ"],
  naresh: ["ನರೇಶ್", "ನರೇಶ"],
  harish: ["ಹರೀಶ್", "ಹರೀಶ"],
  girish: ["ಗಿರೀಶ್", "ಗಿರೀಶ"],
  satish: ["ಸತೀಶ್", "ಸತೀಶ"],
  jagadish: ["ಜಗದೀಶ್", "ಜಗದೀಶ"],
  mangesh: ["ಮಂಗೇಶ್", "ಮಂಗೇಶ"],
  yogesh: ["ಯೋಗೇಶ್", "ಯೋಗೇಶ"],
  prakash: ["ಪ್ರಕಾಶ್", "ಪ್ರಕಾಶ"],
  subhash: ["ಸುಭಾಷ್", "ಸುಭಾಷ"],
  santosh: ["ಸಂತೋಷ್", "ಸಂತೋಷ"],
  ashok: ["ಅಶೋಕ್", "ಅಶೋಕ"],
  deepak: ["ದೀಪಕ್", "ದೀಪಕ"],
  karthik: ["ಕಾರ್ತಿಕ್", "ಕಾರ್ತಿಕ"],
  kartik: ["ಕಾರ್ತಿಕ್", "ಕಾರ್ತಿಕ"],
  kumar: ["ಕುಮಾರ್", "ಕುಮಾರ"],
  raj: ["ರಾಜ್", "ರಾಜ"],
  raja: ["ರಾಜ", "ರಾಜಾ"],
  raju: ["ರಾಜು"],
  rajan: ["ರಾಜನ್"],
  rajendra: ["ರಾಜೇಂದ್ರ"],
  ravi: ["ರವಿ"],
  ravindra: ["ರವೀಂದ್ರ"],
  ravikumar: ["ರವಿಕುಮಾರ್"],
  manju: ["ಮಂಜು"],
  manjunath: ["ಮಂಜುನಾಥ್", "ಮಂಜುನಾಥ"],
  manjunatha: ["ಮಂಜುನಾಥ"],
  nagaraj: ["ನಾಗರಾಜ್", "ನಾಗರಾಜ"],
  nagaraju: ["ನಾಗರಾಜು"],
  basavaraj: ["ಬಸವರಾಜ್", "ಬಸವರಾಜ"],
  basavaraju: ["ಬಸವರಾಜು"],
  basava: ["ಬಸವ"],
  basanna: ["ಬಸಣ್ಣ"],
  shivakumar: ["ಶಿವಕುಮಾರ್"],
  shiva: ["ಶಿವ"],
  shivu: ["ಶಿವು"],
  shankar: ["ಶಂಕರ್", "ಶಂಕರ"],
  shankara: ["ಶಂಕರ"],
  shanthakumar: ["ಶಾಂತಕುಮಾರ್"],
  sharan: ["ಶರಣ್", "ಶರಣ"],
  sharath: ["ಶರತ್"],
  shashank: ["ಶಶಾಂಕ್"],
  shekhar: ["ಶೇಖರ್", "ಶೇಖರ"],
  siddappa: ["ಸಿದ್ದಪ್ಪ"],
  siddaraju: ["ಸಿದ್ದರಾಜು"],
  siddharth: ["ಸಿದ್ಧಾರ್ಥ್", "ಸಿದ್ಧಾರ್ಥ"],
  vinayak: ["ವಿನಾಯಕ", "ವಿನಾಯಕ್"],
  vinayaka: ["ವಿನಾಯಕ"],
  vinay: ["ವಿನಯ್", "ವಿನಯ"],
  vijay: ["ವಿಜಯ್", "ವಿಜಯ"],
  vijaykumar: ["ವಿಜಯಕುಮಾರ್"],
  vishal: ["ವಿಶಾಲ್"],
  vishnu: ["ವಿಷ್ಣು"],
  vishwanath: ["ವಿಶ್ವನಾಥ್", "ವಿಶ್ವನಾಥ"],
  venkatesh: ["ವೆಂಕಟೇಶ್", "ವೆಂಕಟೇಶ"],
  venkat: ["ವೆಂಕಟ್", "ವೆಂಕಟ"],
  varun: ["ವರುಣ್"],
  vasanth: ["ವಸಂತ್", "ವಸಂತ"],
  veeresh: ["ವೀರೇಶ್", "ವೀರೇಶ"],
  veeranna: ["ವೀರಣ್ಣ"],
  vikram: ["ವಿಕ್ರಮ್", "ವಿಕ್ರಮ"],
  vivek: ["ವಿವೇಕ್"],
  kiran: ["ಕಿರಣ್", "ಕಿರಣ"],
  kishore: ["ಕಿಶೋರ್", "ಕಿಶೋರ"],
  krishna: ["ಕೃಷ್ಣ"],
  krishnappa: ["ಕೃಷ್ಣಪ್ಪ"],
  chetan: ["ಚೇತನ್", "ಚೇತನ"],
  chandu: ["ಚಂದು"],
  chandra: ["ಚಂದ್ರ"],
  chandru: ["ಚಂದ್ರು"],
  chandrashekar: ["ಚಂದ್ರಶೇಖರ್"],
  darshan: ["ದರ್ಶನ್"],
  dev: ["ದೇವ್"],
  devaraj: ["ದೇವರಾಜ್", "ದೇವರಾಜ"],
  devendra: ["ದೇವೇಂದ್ರ"],
  dhananjay: ["ಧನಂಜಯ್", "ಧನಂಜಯ"],
  gopal: ["ಗೋಪಾಲ್", "ಗೋಪಾಲ"],
  govind: ["ಗೋವಿಂದ್", "ಗೋವಿಂದ"],
  govinda: ["ಗೋವಿಂದ"],
  guru: ["ಗುರು"],
  gururaj: ["ಗುರುರಾಜ್"],
  hanumanth: ["ಹನುಮಂತ್", "ಹನುಮಂತ"],
  hanumantha: ["ಹನುಮಂತ"],
  hemanth: ["ಹೇಮಂತ್", "ಹೇಮಂತ"],
  imran: ["ಇಮ್ರಾನ್"],
  irfan: ["ಇರ್ಫಾನ್"],
  ismail: ["ಇಸ್ಮಾಯಿಲ್"],
  javed: ["ಜಾವೇದ್"],
  jayanna: ["ಜಯಣ್ಣ"],
  jayaraj: ["ಜಯರಾಜ್"],
  jeevan: ["ಜೀವನ್"],
  kailash: ["ಕೈಲಾಶ್"],
  kalyan: ["ಕಲ್ಯಾಣ್"],
  kantharaj: ["ಕಾಂತರಾಜ್"],
  keshav: ["ಕೇಶವ್", "ಕೇಶವ"],
  kempegowda: ["ಕೆಂಪೇಗೌಡ"],
  kempanna: ["ಕೆಂಪಣ್ಣ"],
  koti: ["ಕೋಟಿ"],
  lakshman: ["ಲಕ್ಷ್ಮಣ್", "ಲಕ್ಷ್ಮಣ"],
  lingappa: ["ಲಿಂಗಪ್ಪ"],
  lokanath: ["ಲೋಕನಾಥ್"],
  madan: ["ಮದನ್"],
  madhu: ["ಮಧು"],
  mahadev: ["ಮಹಾದೇವ್", "ಮಹಾದೇವ"],
  mahadeva: ["ಮಹಾದೇವ"],
  mallappa: ["ಮಲ್ಲಪ್ಪ"],
  mallesh: ["ಮಲ್ಲೇಶ್", "ಮಲ್ಲೇಶ"],
  mallikarjun: ["ಮಲ್ಲಿಕಾರ್ಜುನ್", "ಮಲ್ಲಿಕಾರ್ಜುನ"],
  maruthi: ["ಮಾರುತಿ"],
  mohan: ["ಮೋಹನ್", "ಮೋಹನ"],
  mohammed: ["ಮೊಹಮ್ಮದ್"],
  mohammad: ["ಮೊಹಮ್ಮದ್"],
  muniraju: ["ಮುನಿರಾಜು"],
  munna: ["ಮುನ್ನಾ"],
  murthy: ["ಮೂರ್ತಿ"],
  nagu: ["ನಾಗು"],
  nagendra: ["ನಾಗೇಂದ್ರ"],
  nanjappa: ["ನಂಜಪ್ಪ"],
  nanjunda: ["ನಂಜುಂಡ"],
  narayan: ["ನಾರಾಯಣ್", "ನಾರಾಯಣ"],
  narayana: ["ನಾರಾಯಣ"],
  narayanappa: ["ನಾರಾಯಣಪ್ಪ"],
  naveen: ["ನವೀನ್"],
  nithin: ["ನಿತಿನ್"],
  nitin: ["ನಿತಿನ್"],
  pavan: ["ಪವನ್"],
  pradeep: ["ಪ್ರದೀಪ್"],
  pramod: ["ಪ್ರಮೋದ್"],
  prasad: ["ಪ್ರಸಾದ್"],
  prasanna: ["ಪ್ರಸನ್ನ"],
  prashanth: ["ಪ್ರಶಾಂತ್"],
  praveen: ["ಪ್ರವೀಣ್"],
  preetham: ["ಪ್ರೀತಮ್"],
  puttaraju: ["ಪುಟ್ಟರಾಜು"],
  raghav: ["ರಾಘವ್", "ರಾಘವ"],
  raghavendra: ["ರಾಘವೇಂದ್ರ"],
  raghu: ["ರಘು"],
  rahul: ["ರಾಹುಲ್"],
  ramu: ["ರಾಮು"],
  ramanna: ["ರಾಮಣ್ಣ"],
  ramappa: ["ರಾಮಪ್ಪ"],
  rangappa: ["ರಂಗಪ್ಪ"],
  ranganath: ["ರಂಗನಾಥ್"],
  ranga: ["ರಂಗ"],
  rohan: ["ರೋಹನ್"],
  rohit: ["ರೋಹಿತ್"],
  rudresh: ["ರುದ್ರೇಶ್"],
  sachin: ["ಸಚಿನ್"],
  sagar: ["ಸಾಗರ್"],
  salman: ["ಸಲ್ಮಾನ್"],
  sameer: ["ಸಮೀರ್"],
  sandeep: ["ಸಂದೀಪ್"],
  sanjay: ["ಸಂಜಯ್"],
  sanju: ["ಸಂಜು"],
  sannappa: ["ಸಣ್ಣಪ್ಪ"],
  saravanan: ["ಶರವಣನ್"],
  shafi: ["ಶಫಿ"],
  shabbir: ["ಶಬ್ಬೀರ್"],
  srinivas: ["ಶ್ರೀನಿವಾಸ್", "ಶ್ರೀನಿವಾಸ"],
  srinivasa: ["ಶ್ರೀನಿವಾಸ"],
  sriram: ["ಶ್ರೀರಾಮ್"],
  subramanya: ["ಸುಬ್ರಮಣ್ಯ"],
  sudhakar: ["ಸುಧಾಕರ್"],
  sudhir: ["ಸುಧೀರ್"],
  suhas: ["ಸುಹಾಸ್"],
  suman: ["ಸುಮನ್"],
  sunil: ["ಸುನೀಲ್"],
  surya: ["ಸೂರ್ಯ"],
  swamy: ["ಸ್ವಾಮಿ"],
  thimmaiah: ["ತಿಮ್ಮಯ್ಯ"],
  thimmappa: ["ತಿಮ್ಮಪ್ಪ"],
  umakanth: ["ಉಮಾಕಾಂತ್"],
  yash: ["ಯಶ್"],
  yashwanth: ["ಯಶವಂತ್"],
  yellappa: ["ಯಲ್ಲಪ್ಪ"],
  abdul: ["ಅಬ್ದುಲ್"],
  abhishek: ["ಅಭಿಷೇಕ್"],
  ajay: ["ಅಜಯ್"],
  akash: ["ಆಕಾಶ್"],
  anil: ["ಅನಿಲ್"],
  anand: ["ಆನಂದ್", "ಆನಂದ"],
  ananth: ["ಅನಂತ್", "ಅನಂತ"],
  anilkumar: ["ಅನಿಲ್ ಕುಮಾರ್"],
  arjun: ["ಅರ್ಜುನ್"],
  arun: ["ಅರುಣ್"],
  arunkumar: ["ಅರುಣ್ ಕುಮಾರ್"],
  ashraf: ["ಅಶ್ರಫ್"],
  ashwin: ["ಅಶ್ವಿನ್"],
  babu: ["ಬಾಬು"],
  balu: ["ಬಾಲು"],
  balaji: ["ಬಾಲಾಜಿ"],
  bharath: ["ಭರತ್"],
  bhaskar: ["ಭಾಸ್ಕರ್"],
  bheemappa: ["ಭೀಮಪ್ಪ"],
  boja: ["ಭೋಜ"],
  chand: ["ಚಾಂದ್"],
  deepu: ["ದೀಪು"],
  dilip: ["ದಿಲೀಪ್"],
  farooq: ["ಫಾರೂಕ್"],
  firoz: ["ಫಿರೋಜ್"],
  gajendra: ["ಗಜೇಂದ್ರ"],
  gangadhar: ["ಗಂಗಾಧರ್"],
  gautham: ["ಗೌತಮ್"],
  harsha: ["ಹರ್ಷ"],
  harshith: ["ಹರ್ಷಿತ್"],
  iqbal: ["ಇಕ್ಬಾಲ್"],
  karim: ["ಕರೀಂ"],
  kashim: ["ಕಾಶೀಂ"],
  khalid: ["ಖಾಲಿದ್"],
  laxman: ["ಲಕ್ಷ್ಮಣ್", "ಲಕ್ಷ್ಮಣ"],
  lokeshwar: ["ಲೋಕೇಶ್ವರ್"],
  madhukar: ["ಮಧುಕರ್"],
  mahantesh: ["ಮಹಾಂತೇಶ್"],
  mahendra: ["ಮಹೇಂದ್ರ"],
  maheshwar: ["ಮಹೇಶ್ವರ್"],
  manikanta: ["ಮಣಿಕಂಠ"],
  manoj: ["ಮನೋಜ್"],
  mustafa: ["ಮುಸ್ತಾಫಾ"],
  nabeel: ["ನಬೀಲ್"],
  naseer: ["ನಸೀರ್"],
  nizam: ["ನಿಜಾಮ್"],
  omkar: ["ಓಂಕಾರ್"],
  paramesh: ["ಪರಮೇಶ್"],
  parashuram: ["ಪರಶುರಾಮ್"],
  punith: ["ಪುನೀತ್"],
  rafeeq: ["ರಫೀಕ್"],
  rahim: ["ರಹೀಂ"],
  rashid: ["ರಶೀದ್"],
  riyaz: ["ರಿಯಾಜ್"],
  sadik: ["ಸಾದಿಕ್"],
  sadiq: ["ಸಾದಿಕ್"],
  sajjad: ["ಸಜ್ಜಾದ್"],
  shivaraj: ["ಶಿವರಾಜ್"],
  shivaraju: ["ಶಿವರಾಜು"],
  shrikanth: ["ಶ್ರೀಕಾಂತ್"],
  srikanth: ["ಶ್ರೀಕಾಂತ್"],
  syed: ["ಸೈಯದ್"],
  tarun: ["ತರುಣ್"],
  tejas: ["ತೇಜಸ್"],
  veerabhadra: ["ವೀರಭದ್ರ"],
  virupaksha: ["ವಿರೂಪಾಕ್ಷ"],
  wasim: ["ವಸೀಮ್"],
  yusuf: ["ಯೂಸುಫ್"],
  zafar: ["ಜಫರ್"],

  // Common female names
  lakshmi: ["ಲಕ್ಷ್ಮೀ", "ಲಕ್ಷ್ಮಿ"],
  laxmi: ["ಲಕ್ಷ್ಮೀ", "ಲಕ್ಷ್ಮಿ"],
  anitha: ["ಅನಿತಾ", "ಅನಿತ"],
  asha: ["ಆಶಾ"],
  bhagya: ["ಭಾಗ್ಯ"],
  bhavya: ["ಭವ್ಯ"],
  chitra: ["ಚಿತ್ರಾ", "ಚಿತ್ರ"],
  deepa: ["ದೀಪಾ", "ದೀಪ"],
  devi: ["ದೇವಿ"],
  divya: ["ದಿವ್ಯ"],
  gayathri: ["ಗಾಯತ್ರಿ"],
  geetha: ["ಗೀತಾ", "ಗೀತ"],
  gita: ["ಗೀತಾ"],
  hema: ["ಹೇಮಾ"],
  indira: ["ಇಂದಿರಾ"],
  jaya: ["ಜಯ", "ಜಯಾ"],
  jyothi: ["ಜ್ಯೋತಿ"],
  kalpana: ["ಕಲ್ಪನಾ"],
  kamala: ["ಕಮಲಾ", "ಕಮಲ"],
  kavitha: ["ಕವಿತಾ", "ಕವಿತ"],
  kavya: ["ಕಾವ್ಯ"],
  latha: ["ಲತಾ"],
  leela: ["ಲೀಲಾ"],
  madhuri: ["ಮಾಧುರಿ"],
  mamatha: ["ಮಮತಾ"],
  manjula: ["ಮಂಜುಳಾ", "ಮಂಜುಳ"],
  meena: ["ಮೀನಾ"],
  meenakshi: ["ಮೀನಾಕ್ಷಿ"],
  nagarathna: ["ನಾಗರತ್ನ"],
  nalini: ["ನಳಿನಿ"],
  nandini: ["ನಂದಿನಿ"],
  nirmala: ["ನಿರ್ಮಲಾ"],
  padma: ["ಪದ್ಮಾ", "ಪದ್ಮ"],
  parvathi: ["ಪಾರ್ವತಿ"],
  pooja: ["ಪೂಜಾ"],
  prabha: ["ಪ್ರಭಾ"],
  prema: ["ಪ್ರೇಮಾ", "ಪ್ರೇಮ"],
  priya: ["ಪ್ರಿಯಾ", "ಪ್ರಿಯ"],
  pushpa: ["ಪುಷ್ಪಾ", "ಪುಷ್ಪ"],
  radha: ["ರಾಧಾ", "ರಾಧ"],
  rajeshwari: ["ರಾಜೇಶ್ವರಿ"],
  rani: ["ರಾಣಿ"],
  rashmi: ["ರಶ್ಮಿ"],
  rekha: ["ರೇಖಾ"],
  renuka: ["ರೇಣುಕಾ"],
  roopa: ["ರೂಪಾ", "ರೂಪ"],
  saraswathi: ["ಸರಸ್ವತಿ"],
  sarala: ["ಸರಳಾ"],
  sarojamma: ["ಸರೋಜಮ್ಮ"],
  savitha: ["ಸವಿತಾ", "ಸವಿತ"],
  seema: ["ಸೀಮಾ"],
  shailaja: ["ಶೈಲಜಾ"],
  shantha: ["ಶಾಂತಾ", "ಶಾಂತ"],
  sharada: ["ಶಾರದಾ"],
  shashi: ["ಶಶಿ"],
  sheela: ["ಶೀಲಾ"],
  shilpa: ["ಶಿಲ್ಪಾ"],
  shobha: ["ಶೋಭಾ"],
  shruthi: ["ಶ್ರುತಿ"],
  sindhu: ["ಸಿಂಧು"],
  smitha: ["ಸ್ಮಿತಾ"],
  sneha: ["ಸ್ನೇಹಾ"],
  soumya: ["ಸೌಮ್ಯ"],
  sowmya: ["ಸೌಮ್ಯ"],
  sudha: ["ಸುಧಾ"],
  sujatha: ["ಸುಜಾತಾ"],
  suma: ["ಸುಮಾ"],
  sunitha: ["ಸುನಿತಾ"],
  sushma: ["ಸುಷ್ಮಾ"],
  swathi: ["ಸ್ವಾತಿ"],
  thulasi: ["ತುಳಸಿ"],
  uma: ["ಉಮಾ"],
  usha: ["ಉಷಾ"],
  vanitha: ["ವನಿತಾ"],
  vasantha: ["ವಸಂತಾ"],
  vijaya: ["ವಿಜಯಾ", "ವಿಜಯ"],
  yashoda: ["ಯಶೋದಾ"],
  fathima: ["ಫಾತಿಮಾ"],
  ayesha: ["ಆಯಿಷಾ"],
  salma: ["ಸಲ್ಮಾ"],
  zoya: ["ಜೋಯಾ"],
  ammaji: ["ಅಮ್ಮಾಜಿ"],
  tayamma: ["ತಾಯಮ್ಮ"],
  gangamma: ["ಗಂಗಮ್ಮ"],
  lakshmamma: ["ಲಕ್ಷ್ಮಮ್ಮ"],
  narasamma: ["ನರಸಮ್ಮ"],
  mahadevamma: ["ಮಹದೇವಮ್ಮ"],
  parvathamma: ["ಪಾರ್ವತಮ್ಮ"],
  shivamma: ["ಶಿವಮ್ಮ"],
  gowramma: ["ಗೌರಮ್ಮ"],
  chennamma: ["ಚೆನ್ನಮ್ಮ"],
  ningamma: ["ನಿಂಗಮ್ಮ"],
  ramakka: ["ರಾಮಕ್ಕ"],
  venkatamma: ["ವೆಂಕಟಮ್ಮ"],

  // Surnames, honorifics & communities
  gowda: ["ಗೌಡ"],
  gowdar: ["ಗೌಡರ್"],
  shetty: ["ಶೆಟ್ಟಿ"],
  reddy: ["ರೆಡ್ಡಿ"],
  naik: ["ನಾಯಕ್"],
  nayak: ["ನಾಯಕ್"],
  naidu: ["ನಾಯ್ಡು"],
  rao: ["ರಾವ್"],
  bhat: ["ಭಟ್"],
  bhatt: ["ಭಟ್"],
  hegde: ["ಹೆಗ್ಡೆ"],
  kulkarni: ["ಕುಲಕರ್ಣಿ"],
  desai: ["ದೇಸಾಯಿ"],
  joshi: ["ಜೋಶಿ"],
  patil: ["ಪಾಟೀಲ್", "ಪಾಟೀಲ"],
  patel: ["ಪಟೇಲ್"],
  pujari: ["ಪೂಜಾರಿ"],
  acharya: ["ಆಚಾರ್ಯ"],
  achar: ["ಆಚಾರ್"],
  sharma: ["ಶರ್ಮಾ"],
  verma: ["ವರ್ಮಾ"],
  singh: ["ಸಿಂಗ್"],
  khan: ["ಖಾನ್"],
  shaikh: ["ಶೇಖ್"],
  sheikh: ["ಶೇಖ್"],
  pasha: ["ಪಾಷಾ", "ಪಾಷ"],
  baig: ["ಬೇಗ್"],
  ali: ["ಅಲಿ"],
  ahmad: ["ಅಹ್ಮದ್"],
  ahmed: ["ಅಹ್ಮದ್"],
  begum: ["ಬೇಗಂ"],
  bibi: ["ಬೀಬಿ"],
  madivala: ["ಮಡಿವಾಳ"],
  banjara: ["ಬಂಜಾರ"],
  lingayat: ["ಲಿಂಗಾಯತ"],
  kumbhar: ["ಕುಂಬಾರ್"],
  kammar: ["ಕಮ್ಮಾರ್"],
  kuruba: ["ಕುರುಬ"],
  poojary: ["ಪೂಜಾರಿ"],
  kulal: ["ಕುಲಾಲ್"],
  moolya: ["ಮೂಲ್ಯ"],
  billava: ["ಬಿಲ್ಲವ"],
  suvarna: ["ಸುವರ್ಣ"],
  kotian: ["ಕೋಟ್ಯಾನ್"],
  salina: ["ಸಾಲಿಯಾನ್"],
  saliyan: ["ಸಾಲಿಯಾನ್"],
  anna: ["ಅಣ್ಣ"],
  appa: ["ಅಪ್ಪ"],
  amma: ["ಅಮ್ಮ"],
  akka: ["ಅಕ್ಕ"],
  ajja: ["ಅಜ್ಜ"],
  ajji: ["ಅಜ್ಜಿ"],
  uncle: ["ಅಂಕಲ್"],
  aunty: ["ಆಂಟಿ"],
  sir: ["ಸರ್"],
  master: ["ಮಾಸ್ಟರ್"],
  shri: ["ಶ್ರೀ"],
  sri: ["ಶ್ರೀ"],
  smt: ["ಶ್ರೀಮತಿ"],
  mister: ["ಶ್ರೀ"],
  guruji: ["ಗುರೂಜಿ"],
  swamiji: ["ಸ್ವಾಮೀಜಿ"],

  // Shop / Business / Extra-name identifiers
  angadi: ["ಅಂಗಡಿ"],
  shop: ["ಶಾಪ್", "ಅಂಗಡಿ"],
  store: ["ಸ್ಟೋರ್"],
  stores: ["ಸ್ಟೋರ್ಸ್"],
  hotel: ["ಹೋಟೆಲ್"],
  bakery: ["ಬೇಕರಿ"],
  tea: ["ಟೀ"],
  coffee: ["ಕಾಫಿ"],
  cafe: ["ಕೆಫೆ"],
  canteen: ["ಕ್ಯಾಂಟೀನ್"],
  mess: ["ಮೆಸ್"],
  dhaba: ["ಢಾಬಾ"],
  darshini: ["ದರ್ಶಿನಿ"],
  medical: ["ಮೆಡಿಕಲ್"],
  pharmacy: ["ಫಾರ್ಮಸಿ"],
  clinic: ["ಕ್ಲಿನಿಕ್"],
  provision: ["ಪ್ರೊವಿಷನ್"],
  kirana: ["ಕಿರಾಣಿ"],
  kirani: ["ಕಿರಾಣಿ"],
  general: ["ಜನರಲ್"],
  fancy: ["ಫ್ಯಾನ್ಸಿ"],
  garments: ["ಗಾರ್ಮೆಂಟ್ಸ್"],
  textiles: ["ಟೆಕ್ಸ್‌ಟೈಲ್ಸ್"],
  saree: ["ಸೀರೆ"],
  cloth: ["ಬಟ್ಟೆ"],
  batte: ["ಬಟ್ಟೆ"],
  tailor: ["ಟೈಲರ್"],
  salon: ["ಸಲೂನ್"],
  saloon: ["ಸಲೂನ್"],
  barber: ["ಕ್ಷೌರಿಕ", "ಬಾರ್ಬರ್"],
  laundry: ["ಲಾಂಡ್ರಿ"],
  mobile: ["ಮೊಬೈಲ್"],
  xerox: ["ಜೆರಾಕ್ಸ್"],
  stationery: ["ಸ್ಟೇಷನರಿ"],
  hardware: ["ಹಾರ್ಡ್‌ವೇರ್"],
  electrical: ["ಎಲೆಕ್ಟ್ರಿಕಲ್"],
  electrician: ["ಎಲೆಕ್ಟ್ರಿಷಿಯನ್"],
  plumber: ["ಪ್ಲಂಬರ್"],
  painter: ["ಪೇಂಟರ್"],
  carpenter: ["ಕಾರ್ಪೆಂಟರ್", "ಬಡಗಿ"],
  welding: ["ವೆಲ್ಡಿಂಗ್"],
  garage: ["ಗ್ಯಾರೇಜ್"],
  mechanic: ["ಮೆಕ್ಯಾನಿಕ್"],
  puncture: ["ಪಂಚರ್"],
  tyre: ["ಟೈರ್"],
  auto: ["ಆಟೋ"],
  cab: ["ಕ್ಯಾಬ್"],
  taxi: ["ಟ್ಯಾಕ್ಸಿ"],
  tempo: ["ಟೆಂಪೋ"],
  lorry: ["ಲಾರಿ"],
  bus: ["ಬಸ್"],
  van: ["ವ್ಯಾನ್"],
  driver: ["ಡ್ರೈವರ್"],
  bike: ["ಬೈಕ್"],
  scooter: ["ಸ್ಕೂಟರ್"],
  cycle: ["ಸೈಕಲ್"],
  fruit: ["ಹಣ್ಣು"],
  hannu: ["ಹಣ್ಣು"],
  fruits: ["ಹಣ್ಣುಗಳು"],
  vegetable: ["ತರಕಾರಿ"],
  veg: ["ತರಕಾರಿ"],
  tharkari: ["ತರಕಾರಿ"],
  flower: ["ಹೂವು"],
  hoovu: ["ಹೂವು"],
  hoovina: ["ಹೂವಿನ"],
  milk: ["ಹಾಲು"],
  haalu: ["ಹಾಲು"],
  dairy: ["ಡೈರಿ"],
  chicken: ["ಚಿಕನ್"],
  mutton: ["ಮಟನ್"],
  fish: ["ಮೀನು"],
  meenu: ["ಮೀನು"],
  egg: ["ಮೊಟ್ಟೆ"],
  motte: ["ಮೊಟ್ಟೆ"],
  pan: ["ಪಾನ್"],
  beeda: ["ಬೀಡಾ"],
  juice: ["ಜ್ಯೂಸ್"],
  sweets: ["ಸ್ವೀಟ್ಸ್"],
  sweet: ["ಸ್ವೀಟ್"],
  rice: ["ಅಕ್ಕಿ"],
  akki: ["ಅಕ್ಕಿ"],
  mill: ["ಮಿಲ್"],
  flour: ["ಹಿಟ್ಟು"],
  oil: ["ಎಣ್ಣೆ"],
  gas: ["ಗ್ಯಾಸ್"],
  water: ["ನೀರು"],
  neeru: ["ನೀರು"],
  ice: ["ಐಸ್"],
  cement: ["ಸಿಮೆಂಟ್"],
  sand: ["ಮರಳು"],
  brick: ["ಇಟ್ಟಿಗೆ"],
  timber: ["ಟಿಂಬರ್"],
  plywood: ["ಪ್ಲೈವುಡ್"],
  glass: ["ಗ್ಲಾಸ್"],
  steel: ["ಸ್ಟೀಲ್"],
  plastic: ["ಪ್ಲಾಸ್ಟಿಕ್"],
  scrap: ["ಸ್ಕ್ರ್ಯಾಪ್", "ಗುಜರಿ"],
  gujari: ["ಗುಜರಿ"],
  watch: ["ವಾಚ್"],
  jewellery: ["ಜ್ಯುವೆಲ್ಲರಿ"],
  gold: ["ಚಿನ್ನ"],
  silver: ["ಬೆಳ್ಳಿ"],
  photo: ["ಫೋಟೋ"],
  studio: ["ಸ್ಟುಡಿಯೋ"],
  print: ["ಪ್ರಿಂಟ್"],
  press: ["ಪ್ರೆಸ್"],
  book: ["ಬುಕ್"],
  gift: ["ಗಿಫ್ಟ್"],
  toy: ["ಟಾಯ್"],
  shoe: ["ಶೂ"],
  chappal: ["ಚಪ್ಪಲಿ"],
  footwear: ["ಫುಟ್‌ವೇರ್"],
  bag: ["ಬ್ಯಾಗ್"],
  belt: ["ಬೆಲ್ಟ್"],
  repair: ["ರಿಪೇರಿ"],
  service: ["ಸರ್ವಿಸ್"],
  wash: ["ವಾಶ್"],
  finance: ["ಫೈನಾನ್ಸ್"],
  market: ["ಮಾರ್ಕೆಟ್", "ಮಾರುಕಟ್ಟೆ"],
  marukatte: ["ಮಾರುಕಟ್ಟೆ"],
  stand: ["ಸ್ಟ್ಯಾಂಡ್"],
  stop: ["ಸ್ಟಾಪ್"],
  circle: ["ಸರ್ಕಲ್"],
  cross: ["ಕ್ರಾಸ್"],
  road: ["ರೋಡ್", "ರಸ್ತೆ"],
  raste: ["ರಸ್ತೆ"],
  street: ["ಬೀದಿ", "ಸ್ಟ್ರೀಟ್"],
  beedi: ["ಬೀದಿ"],
  main: ["ಮೇನ್"],
  ward: ["ವಾರ್ಡ್"],
  nagar: ["ನಗರ"],
  nagara: ["ನಗರ"],
  layout: ["ಲೇಔಟ್"],
  colony: ["ಕಾಲೋನಿ"],
  halli: ["ಹಳ್ಳಿ"],
  ooru: ["ಊರು"],
  kere: ["ಕೆರೆ"],
  gudda: ["ಗುಡ್ಡ"],
  mane: ["ಮನೆ"],
  house: ["ಮನೆ"],
  home: ["ಹೋಮ್"],
  office: ["ಆಫೀಸ್"],
  bank: ["ಬ್ಯಾಂಕ್"],
  school: ["ಸ್ಕೂಲ್"],
  college: ["ಕಾಲೇಜ್"],
  temple: ["ದೇವಸ್ಥಾನ"],
  devasthana: ["ದೇವಸ್ಥಾನ"],
  masjid: ["ಮಸೀದಿ"],
  church: ["ಚರ್ಚ್"],
  hospital: ["ಆಸ್ಪತ್ರೆ"],
  petrol: ["ಪೆಟ್ರೋಲ್"],
  bunk: ["ಬಂಕ್"],
  gate: ["ಗೇಟ್"],
  corner: ["ಕಾರ್ನರ್"],
  near: ["ಹತ್ತಿರ"],
  hattira: ["ಹತ್ತಿರ"],
  old: ["ಹಳೆ"],
  hale: ["ಹಳೆ"],
  new: ["ಹೊಸ"],
  hosa: ["ಹೊಸ"],
  big: ["ದೊಡ್ಡ"],
  dodda: ["ದೊಡ್ಡ"],
  small: ["ಚಿಕ್ಕ"],
  chikka: ["ಚಿಕ್ಕ"],
  chikkanna: ["ಚಿಕ್ಕಣ್ಣ"],
  doddanna: ["ದೊಡ್ಡಣ್ಣ"],
  east: ["ಪೂರ್ವ"],
  west: ["ಪಶ್ಚಿಮ"],
  north: ["ಉತ್ತರ"],
  south: ["ದಕ್ಷಿಣ"],

  // Major Karnataka places
  bengaluru: ["ಬೆಂಗಳೂರು"],
  bangalore: ["ಬೆಂಗಳೂರು"],
  mysuru: ["ಮೈಸೂರು"],
  mysore: ["ಮೈಸೂರು"],
  hubballi: ["ಹುಬ್ಬಳ್ಳಿ"],
  hubli: ["ಹುಬ್ಬಳ್ಳಿ"],
  dharwad: ["ಧಾರವಾಡ"],
  mangaluru: ["ಮಂಗಳೂರು"],
  mangalore: ["ಮಂಗಳೂರು"],
  belagavi: ["ಬೆಳಗಾವಿ"],
  belgaum: ["ಬೆಳಗಾವಿ"],
  kalaburagi: ["ಕಲಬುರಗಿ"],
  ballari: ["ಬಳ್ಳಾರಿ"],
  bellary: ["ಬಳ್ಳಾರಿ"],
  davanagere: ["ದಾವಣಗೆರೆ"],
  shivamogga: ["ಶಿವಮೊಗ್ಗ"],
  shimoga: ["ಶಿವಮೊಗ್ಗ"],
  tumakuru: ["ತುಮಕೂರು"],
  tumkur: ["ತುಮಕೂರು"],
  udupi: ["ಉಡುಪಿ"],
  hassan: ["ಹಾಸನ"],
  mandya: ["ಮಂಡ್ಯ"],
  kolar: ["ಕೋಲಾರ"],
  raichur: ["ರಾಯಚೂರು"],
  bidar: ["ಬೀದರ್"],
  vijayapura: ["ವಿಜಯಪುರ"],
  gadag: ["ಗದಗ"],
  haveri: ["ಹಾವೇರಿ"],
  koppal: ["ಕೊಪ್ಪಳ"],
  chitradurga: ["ಚಿತ್ರದುರ್ಗ"],
  chikkamagaluru: ["ಚಿಕ್ಕಮಗಳೂರು"],
  chamarajanagar: ["ಚಾಮರಾಜನಗರ"],
  bagalkot: ["ಬಾಗಲಕೋಟೆ"],
  karwar: ["ಕಾರವಾರ"],
  yadgir: ["ಯಾದಗಿರಿ"],
  chikkaballapur: ["ಚಿಕ್ಕಬಳ್ಳಾಪುರ"],
  ramanagara: ["ರಾಮನಗರ"],
  hospet: ["ಹೊಸಪೇಟೆ"],
  bhadravathi: ["ಭದ್ರಾವತಿ"],
  tirthahalli: ["ತೀರ್ಥಹಳ್ಳಿ"],
  sagar_town: ["ಸಾಗರ"],
  sirsi: ["ಶಿರಸಿ"],
  puttur: ["ಪುತ್ತೂರು"],
  kundapura: ["ಕುಂದಾಪುರ"],
  karatagi: ["ಕಾರಟಗಿ"],
  gangavathi: ["ಗಂಗಾವತಿ"],
  tiptur: ["ತಿಪಟೂರು"],
  arkalgud: ["ಅರಕಲಗೂಡು"],
  sullia: ["ಸುಳ್ಯ"],
  moodbidri: ["ಮೂಡುಬಿದಿರೆ"],
  bantwal: ["ಬಂಟ್ವಾಳ"],
  channapatna: ["ಚನ್ನಪಟ್ಟಣ"],
  kanakapura: ["ಕನಕಪುರ"],
  maddur: ["ಮದ್ದೂರು"],
  malavalli: ["ಮಳವಳ್ಳಿ"],
  pandavapura: ["ಪಾಂಡವಪುರ"],
  srirangapatna: ["ಶ್ರೀರಂಗಪಟ್ಟಣ"],
  nanjangud: ["ನಂಜನಗೂಡು"],
  hunsur: ["ಹುಣಸೂರು"],
  gundlupet: ["ಗುಂಡ್ಲುಪೇಟೆ"],
  yelahanka: ["ಯಲಹಂಕ"],
  jayanagar: ["ಜಯನಗರ"],
  malleshwaram: ["ಮಲ್ಲೇಶ್ವರಂ"],
  rajajinagar: ["ರಾಜಾಜಿನಗರ"],
  whitefield: ["ವೈಟ್‌ಫೀಲ್ಡ್"],
  hebbal: ["ಹೆಬ್ಬಾಳ"],
  peenya: ["ಪೀಣ್ಯ"],
  kengeri: ["ಕೆಂಗೇರಿ"],
  banashankari: ["ಬನಶಂಕರಿ"],
  indiranagar: ["ಇಂದಿರಾನಗರ"],
  koramangala: ["ಕೋರಮಂಗಲ"],
  majestic: ["ಮೆಜೆಸ್ಟಿಕ್"],
  kr_market: ["ಕೆಆರ್ ಮಾರ್ಕೆಟ್"],
  bazaar: ["ಬಜಾರ್"],
};

// Independent vowels (longest match first)
const INDEPENDENT_VOWELS: ReadonlyArray<readonly [string, string]> = [
  ["au", "ಔ"],
  ["ou", "ಔ"],
  ["ai", "ಐ"],
  ["aa", "ಆ"],
  ["ee", "ಈ"],
  ["ii", "ಈ"],
  ["oo", "ಊ"],
  ["uu", "ಊ"],
  ["ru", "ಋ"],
  ["A", "ಆ"],
  ["I", "ಈ"],
  ["U", "ಊ"],
  ["E", "ಏ"],
  ["O", "ಓ"],
  ["a", "ಅ"],
  ["i", "ಇ"],
  ["u", "ಉ"],
  ["e", "ಎ"],
  ["o", "ಒ"],
];

// Dependent vowel signs (matras)
const VOWEL_SIGNS: ReadonlyArray<readonly [string, string]> = [
  ["au", "ೌ"],
  ["ou", "ೌ"],
  ["ai", "ೈ"],
  ["aa", "ಾ"],
  ["ee", "ೀ"],
  ["ii", "ೀ"],
  ["oo", "ೂ"],
  ["uu", "ೂ"],
  ["A", "ಾ"],
  ["I", "ೀ"],
  ["U", "ೂ"],
  ["E", "ೇ"],
  ["O", "ೋ"],
  ["a", ""], // inherent vowel
  ["i", "ಿ"],
  ["u", "ು"],
  ["e", "ೆ"],
  ["o", "ೊ"],
];

// Consonants (longest match first — aspirated & digraphs before single letters)
const CONSONANTS: ReadonlyArray<readonly [string, string]> = [
  ["ksh", "ಕ್ಷ"],
  ["jny", "ಜ್ಞ"],
  ["gny", "ಜ್ಞ"],
  ["chh", "ಛ"],
  ["kh", "ಖ"],
  ["gh", "ಘ"],
  ["ng", "ಙ"],
  ["ch", "ಚ"],
  ["jh", "ಝ"],
  ["ny", "ಞ"],
  ["Th", "ಠ"],
  ["Dh", "ಢ"],
  ["th", "ಥ"],
  ["dh", "ಧ"],
  ["ph", "ಫ"],
  ["bh", "ಭ"],
  ["sh", "ಶ"],
  ["Sh", "ಷ"],
  ["T", "ಟ"],
  ["D", "ಡ"],
  ["N", "ಣ"],
  ["L", "ಳ"],
  ["k", "ಕ"],
  ["g", "ಗ"],
  ["c", "ಚ"],
  ["j", "ಜ"],
  ["t", "ತ"],
  ["d", "ದ"],
  ["n", "ನ"],
  ["p", "ಪ"],
  ["f", "ಫ"],
  ["b", "ಬ"],
  ["m", "ಮ"],
  ["y", "ಯ"],
  ["r", "ರ"],
  ["l", "ಲ"],
  ["v", "ವ"],
  ["w", "ವ"],
  ["s", "ಸ"],
  ["h", "ಹ"],
  ["z", "ಜ"],
  ["q", "ಕ"],
  ["x", "ಕ್ಸ್"],
];

const VIRAMA = "್";
const ANUSVARA = "ಂ";

function matchToken(
  input: string,
  pos: number,
  table: ReadonlyArray<readonly [string, string]>,
  caseInsensitive: boolean
): readonly [string, string] | null {
  for (const entry of table) {
    const key = entry[0];
    if (pos + key.length > input.length) continue;
    const slice = input.slice(pos, pos + key.length);
    if (slice === key || (caseInsensitive && slice.toLowerCase() === key.toLowerCase())) {
      return entry;
    }
  }
  return null;
}

/**
 * Deterministic algorithmic phonetic conversion from ASCII token to Kannada.
 */
function phoneticConvert(
  rawWord: string,
  options?: { preferRetroflex?: boolean; trailHalant?: boolean }
): string {
  const preferRetroflex = options?.preferRetroflex ?? false;
  const trailHalant = options?.trailHalant ?? true;
  let result = "";
  let i = 0;

  while (i < rawWord.length) {
    const ch = rawWord[i];
    if (!/[A-Za-z]/.test(ch)) {
      result += ch;
      i += 1;
      continue;
    }

    // Try consonant first
    const cons = matchToken(rawWord, i, CONSONANTS, false) ??
      matchToken(rawWord, i, CONSONANTS, true);

    if (cons) {
      let glyph = cons[1];
      const key = cons[0];
      const nextPos = i + key.length;

      if (preferRetroflex) {
        if (key === "sh") glyph = "ಷ";
        else if (key === "l") glyph = "ಳ";
        else if (key === "n" && nextPos < rawWord.length) glyph = "ಣ";
      }

      // Check vowel sign immediately following consonant
      const vowel = matchToken(rawWord, nextPos, VOWEL_SIGNS, false) ??
        matchToken(rawWord, nextPos, VOWEL_SIGNS, true);

      // Handle syllable-final/pre-consonantal nasal m/n -> anusvara
      const isNasal = key === "n" || key === "m";
      const nextChar = rawWord[nextPos] ?? "";
      const beforeConsonant =
        nextPos < rawWord.length &&
        /[bcdfghjklmnpqrstvwxyz]/i.test(nextChar) &&
        !(key === "n" && nextChar.toLowerCase() === "n") &&
        !(key === "m" && nextChar.toLowerCase() === "m");

      if (isNasal && !vowel && beforeConsonant && result.length > 0) {
        result += ANUSVARA;
        i = nextPos;
        continue;
      }

      if (vowel) {
        result += glyph + vowel[1];
        i = nextPos + vowel[0].length;
        // Double vowel like "e" at word end stays short; already handled
      } else {
        // Consonant cluster or word-final consonant
        const atWordEnd = nextPos >= rawWord.length || !/[A-Za-z]/.test(rawWord[nextPos]);
        if (atWordEnd && !trailHalant) {
          result += glyph;
        } else {
          result += glyph + VIRAMA;
        }
        i = nextPos;
      }
      continue;
    }

    // Try independent vowel
    const indepVowel = matchToken(rawWord, i, INDEPENDENT_VOWELS, false) ??
      matchToken(rawWord, i, INDEPENDENT_VOWELS, true);

    if (indepVowel) {
      result += indepVowel[1];
      i += indepVowel[0].length;
      continue;
    }

    // Fallback copy character
    result += ch;
    i += 1;
  }

  return result;
}

/**
 * Generate deduplicated Kannada transliteration suggestions for a single ASCII word.
 * Always includes the raw English literal last.
 */
export function getKannadaSuggestions(rawWord: string): TransliterationCandidate[] {
  const trimmed = rawWord.trim();
  if (!trimmed || !/^[A-Za-z]+$/.test(trimmed)) return [];

  const lower = trimmed.toLowerCase();
  const seen = new Set<string>();
  const out: TransliterationCandidate[] = [];

  const pushUnique = (
    value: string,
    source: TransliterationCandidate["source"],
    label?: string
  ) => {
    const norm = normalizeNfc(value);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push({ value: norm, label: label ?? norm, source });
  };

  // Layer 1: Curated dictionary match (exact)
  const dictMatches = KANNADA_DICTIONARY[lower];
  if (dictMatches) {
    for (const candidate of dictMatches) {
      pushUnique(candidate, "dictionary");
    }
  }

  // Layer 2: Algorithmic Baraha/ITRANS phonetic conversion + natural variants
  const primary = phoneticConvert(trimmed, { preferRetroflex: false, trailHalant: true });
  pushUnique(primary, "phonetic");

  // Also add non-halant variant for consonant-ending words (e.g. "ramesh" -> "ರಮೇಶ")
  const noHalant = phoneticConvert(trimmed, { preferRetroflex: false, trailHalant: false });
  pushUnique(noHalant, "phonetic");

  // Retroflex variant when word contains sh/l/n
  if (/(sh|l|n)/i.test(trimmed)) {
    const retro = phoneticConvert(trimmed, { preferRetroflex: true, trailHalant: true });
    pushUnique(retro, "phonetic");
  }

  // Keep suggestion list concise (max 4 Kannada candidates + 1 literal English)
  const kannadaOnly = out.slice(0, 4);
  kannadaOnly.push({
    value: trimmed,
    label: `${trimmed} (Keep English)`,
    source: "literal",
  });
  return kannadaOnly;
}

export interface ActiveWordRange {
  word: string;
  start: number;
  end: number;
}

/**
 * Find the contiguous ASCII word touching the caret position inside a multi-word string.
 * Returns null if the caret is not inside/at the end of an ASCII alphabetic token
 * (so already-committed Kannada text and numbers are never hijacked).
 */
export function getActiveAsciiWord(text: string, caret: number): ActiveWordRange | null {
  if (!text) return null;
  const clamped = Math.max(0, Math.min(caret, text.length));

  let start = clamped;
  while (start > 0 && /[A-Za-z]/.test(text[start - 1])) {
    start -= 1;
  }

  let end = clamped;
  while (end < text.length && /[A-Za-z]/.test(text[end])) {
    end += 1;
  }

  if (start === end) return null;
  const word = text.slice(start, end);
  return { word, start, end };
}

/**
 * Check if text still contains an ASCII word (used for non-mutating blur suggestion chip).
 */
export function findFirstAsciiToken(text: string): ActiveWordRange | null {
  const match = /[A-Za-z]{2,}/.exec(text);
  if (!match || match.index === undefined) return null;
  return {
    word: match[0],
    start: match.index,
    end: match.index + match[0].length,
  };
}

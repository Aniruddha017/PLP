/**
 * Dr. A.P.J. Abdul Kalam Technical University (AKTU) Affiliated & Constituent Colleges Database
 * Includes major Government, Autonomous, and Private Engineering Institutes under AKTU.
 */
export const AKTU_COLLEGES = [
  // Government & Autonomous Institutes
  { code: '052', name: 'Institute of Engineering and Technology (IET), Lucknow', city: 'Lucknow', type: 'Government' },
  { code: '104', name: 'Kamla Nehru Institute of Technology (KNIT), Sultanpur', city: 'Sultanpur', type: 'Government' },
  { code: '043', name: 'Bundelkhand Institute of Engineering and Technology (BIET), Jhansi', city: 'Jhansi', type: 'Government' },
  { code: '166', name: 'Dr. Ambedkar Institute of Technology for Handicapped (AITH), Kanpur', city: 'Kanpur', type: 'Government' },
  { code: '737', name: 'Rajkiya Engineering College (REC), Ambedkar Nagar', city: 'Ambedkar Nagar', type: 'Government' },
  { code: '736', name: 'Rajkiya Engineering College (REC), Azamgarh', city: 'Azamgarh', type: 'Government' },
  { code: '734', name: 'Rajkiya Engineering College (REC), Banda', city: 'Banda', type: 'Government' },
  { code: '735', name: 'Rajkiya Engineering College (REC), Bijnor', city: 'Bijnor', type: 'Government' },
  { code: '839', name: 'Rajkiya Engineering College (REC), Kannauj', city: 'Kannauj', type: 'Government' },
  { code: '840', name: 'Rajkiya Engineering College (REC), Mainpuri', city: 'Mainpuri', type: 'Government' },
  { code: '841', name: 'Rajkiya Engineering College (REC), Sonbhadra', city: 'Sonbhadra', type: 'Government' },
  { code: '110', name: 'Uttar Pradesh Textile Technology Institute (UPTTI), Kanpur', city: 'Kanpur', type: 'Government' },
  { code: '091', name: 'Centre for Advanced Studies (CAS), AKTU Lucknow', city: 'Lucknow', type: 'University Campus' },

  // Top Private AKTU Engineering Colleges (NCR: Noida / Greater Noida / Ghaziabad)
  { code: '091', name: 'JSS Academy of Technical Education (JSSATE), Noida', city: 'Noida', type: 'Private' },
  { code: '027', name: 'Ajay Kumar Garg Engineering College (AKGEC), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '029', name: 'KIET Group of Institutions, Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '032', name: 'ABES Engineering College, Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '097', name: 'Galgotias College of Engineering and Technology (GCET), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '192', name: 'G.L. Bajaj Institute of Technology and Management (GLBITM), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '133', name: 'Noida Institute of Engineering and Technology (NIET), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '033', name: 'Raj Kumar Goel Institute of Technology (RKGIT), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '143', name: 'IMS Engineering College (IMSEC), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '030', name: 'Inderprastha Engineering College (IPEC), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '290', name: 'ABES Institute of Technology (ABESIT), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '132', name: 'Greater Noida Institute of Technology (GNIOT), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '193', name: 'United College of Engineering and Research (UCER), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '194', name: 'H.R. Institute of Technology (HRIT), Ghaziabad', city: 'Ghaziabad', type: 'Private' },
  { code: '222', name: 'I.T.S Engineering College, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '152', name: 'Mangalmay Institute of Engineering and Technology, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '153', name: 'Skyline Institute of Engineering and Technology, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '216', name: 'IIMT College of Engineering, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '230', name: 'Dronacharya Group of Institutions, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '096', name: 'Vishveshwarya Group of Institutions (VGI), Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '190', name: 'LLOYD Institute of Engineering and Technology, Greater Noida', city: 'Greater Noida', type: 'Private' },
  { code: '240', name: 'Sunder Deep Engineering College, Ghaziabad', city: 'Ghaziabad', type: 'Private' },

  // Lucknow, Kanpur, Prayagraj, Sultanpur, Agra, Meerut, Bareilly & Other UP Cities
  { code: '164', name: 'Pranveer Singh Institute of Technology (PSIT), Kanpur', city: 'Kanpur', type: 'Private' },
  { code: '054', name: 'Babu Banarasi Das Institute of Technology and Management (BBDITM), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '508', name: 'Babu Banarasi Das Northern India Institute of Technology (BBDNIIT), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '122', name: 'Shri Ramswaroop Memorial College of Engineering and Management (SRMCEM), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '010', name: 'United College of Engineering and Research (UCER), Prayagraj', city: 'Prayagraj', type: 'Private' },
  { code: '110', name: 'United Institute of Technology (UIT), Prayagraj', city: 'Prayagraj', type: 'Private' },
  { code: '068', name: 'Meerut Institute of Engineering and Technology (MIET), Meerut', city: 'Meerut', type: 'Private' },
  { code: '082', name: 'Moradabad Institute of Technology (MIT), Moradabad', city: 'Moradabad', type: 'Private' },
  { code: '014', name: 'Shri Ram Murti Smarak College of Engineering and Technology (SRMSCET), Bareilly', city: 'Bareilly', type: 'Private' },
  { code: '064', name: 'Hindustan College of Science and Technology (HCST), Mathura', city: 'Mathura', type: 'Private' },
  { code: '065', name: 'Babu Mohan Lal Arya Smarak (BMAS) Engineering College, Agra', city: 'Agra', type: 'Private' },
  { code: '004', name: 'Raja Balwant Singh Engineering Technical Campus (RBSETC), Agra', city: 'Agra', type: 'Private' },
  { code: '188', name: 'Kamla Nehru Institute of Physical and Social Sciences (KNIPSS), Sultanpur', city: 'Sultanpur', type: 'Private' },
  { code: '120', name: 'Institute of Technology and Management (ITM), Gorakhpur', city: 'Gorakhpur', type: 'Private' },
  { code: '525', name: 'Buddha Institute of Technology (BIT), Gorakhpur', city: 'Gorakhpur', type: 'Private' },
  { code: '107', name: 'Bansal Institute of Engineering and Technology (BIET), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '123', name: 'Goel Institute of Technology and Management (GITM), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '165', name: 'Kanpur Institute of Technology (KIT), Kanpur', city: 'Kanpur', type: 'Private' },
  { code: '166', name: 'Allenhouse Institute of Technology, Kanpur', city: 'Kanpur', type: 'Private' },
  { code: '128', name: 'Bharat Institute of Technology (BIT), Meerut', city: 'Meerut', type: 'Private' },
  { code: '284', name: 'Dewan VS Institute of Engineering and Technology, Meerut', city: 'Meerut', type: 'Private' },
  { code: '106', name: 'School of Management Sciences (SMS), Lucknow', city: 'Lucknow', type: 'Private' },
  { code: '428', name: 'Kashi Institute of Technology (KIT), Varanasi', city: 'Varanasi', type: 'Private' },
  { code: '108', name: 'Ashoka Institute of Technology and Management, Varanasi', city: 'Varanasi', type: 'Private' },
  { code: '201', name: 'Feroze Gandhi Institute of Engineering and Technology (FGIET), Raebareli', city: 'Raebareli', type: 'Government' },
];

export const getValidSemestersForYear = (year) => {
  const y = Number(year);
  if (!Number.isFinite(y) || y < 1 || y > 4) return [1, 2];
  return [y * 2 - 1, y * 2];
};

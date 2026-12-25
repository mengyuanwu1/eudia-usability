export type PhilosopherPortrait = {
  src: string;
  alt: string;
  position?: string;
  credit: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
};

const asset = (filename: string) => `${import.meta.env.BASE_URL}philosophers/${filename}`;
const commons = (filename: string) =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(filename)}`;

export const PHILOSOPHER_PORTRAITS: Record<string, PhilosopherPortrait> = {
  aristotle: {
    src: asset('aristotle.jpg'),
    position: 'center 90%',
    alt: 'Sculptural bust depicting Aristotle; this is a later artistic representation.',
    credit: 'Bust photograph by Ktrepas',
    sourceUrl: commons('Aristotle bust.jpg'),
    license: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  },
  epictetus: {
    src: asset('epictetus.png'),
    alt: '1605 engraved depiction of Epictetus, made long after his lifetime.',
    credit: 'Engraving by Theodoor Galle after Peter Paul Rubens',
    sourceUrl: commons('Epictetus from L. Annaei Senecae philosophi Opera, 1605, title page detail.png'),
    license: 'Public domain',
  },
  simone_de_beauvoir: {
    src: asset('simone_de_beauvoir.jpg'),
    alt: 'Photograph of Simone de Beauvoir at Lod airport in 1967.',
    credit: 'Moshe Milner / Government Press Office (Israel); Wikimedia Commons crop',
    sourceUrl: commons('Simone De Beauvoir (cropped).jpg'),
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
  confucius: {
    src: asset('confucius.jpg'),
    position: 'center 46%',
    alt: 'Eighteenth-century painted depiction of Confucius, not a contemporary portrait.',
    credit: 'Painting by Kano Michinobu',
    sourceUrl: commons('Portrait of Confucius by Michinobu Kano.jpg'),
    license: 'Public domain',
  },
  bell_hooks: {
    src: asset('bell_hooks.jpg'),
    position: 'right center',
    alt: 'Photograph of bell hooks speaking in 2014.',
    credit: 'Alex Lozupone (Tduk), cropped',
    sourceUrl: commons('Bell hooks, October 2014 (cropped).jpg'),
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  john_dewey: {
    src: asset('john_dewey.jpg'),
    alt: 'Photograph of John Dewey at the University of Chicago in 1902.',
    credit: 'Photograph by Eva Watson-Schütze',
    sourceUrl: commons('John Dewey in 1902.jpg'),
    license: 'Public domain',
  },
  hannah_arendt: {
    src: asset('hannah_arendt.jpg'),
    alt: 'Photograph of Hannah Arendt in 1933.',
    credit: 'Unknown photographer',
    sourceUrl: commons('Hannah Arendt 1933.jpg'),
    license: 'Public domain',
  },
  martha_nussbaum: {
    src: asset('martha_nussbaum.jpg'),
    alt: 'Photograph of Martha Nussbaum in 2010.',
    credit: 'Sally Ryan, cropped via Wikimedia Commons',
    sourceUrl: commons('Martha Nussbaum 2010 (cropped).jpg'),
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
  soren_kierkegaard: {
    src: asset('soren_kierkegaard.jpg'),
    alt: 'Contemporary sketch of Søren Kierkegaard from around 1840.',
    credit: 'Sketch by Niels Christian Kierkegaard; Danish Royal Library',
    sourceUrl: commons('Søren Kierkegaard (1813-1855) - (cropped).jpg'),
    license: 'Public domain',
  },
  laozi: {
    src: asset('laozi.jpg'),
    position: 'center 48%',
    alt: 'Thirteenth-century painted depiction of Laozi, not a contemporary portrait.',
    credit: 'Painting by Mokkei; Okayama Prefectural Museum of Art',
    sourceUrl: commons('Laozi by Mokkei (Okayama Prefectural Museum of Art).jpg'),
    license: 'Public domain',
  },
  john_stuart_mill: {
    src: asset('john_stuart_mill.jpg'),
    alt: 'Photograph of John Stuart Mill around 1870.',
    credit: 'London Stereoscopic Company',
    sourceUrl: commons('John Stuart Mill by London Stereoscopic Company, c1870.jpg'),
    license: 'Public domain',
  },
  iris_murdoch: {
    src: asset('iris_murdoch.jpg'),
    alt: 'Gouache and ink painted portrait of Iris Murdoch by NCMallory.',
    credit: '“IRIS MURDOCH ( English Writer and Philosopher)” by NCMallory',
    sourceUrl: 'https://www.flickr.com/photos/augustusswift/515608826/',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
  },
};

/** Short, sourced introductions shown before the philosophy conversation. */
export type PhilosopherIntroduction = {
  bio: string;
  bioSourceUrl: string;
  quote: string;
  quoteAttribution: string;
  quoteSourceUrl: string;
};

export const PHILOSOPHER_INTRODUCTIONS: Record<string, PhilosopherIntroduction> = {
  aristotle: {
    bio: 'Aristotle (384–322 BCE) was a Greek philosopher who studied with Plato. His ethics asks how habits, character, and practical judgment help a person flourish over a whole life.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/aristotle/',
    quote: 'One swallow does not make a summer.',
    quoteAttribution: 'Nicomachean Ethics, Book I, W. D. Ross translation',
    quoteSourceUrl: 'https://classics.mit.edu/Aristotle/nicomachaen.1.i.html',
  },
  epictetus: {
    bio: 'Epictetus (c. 50–135 CE) was a Greek Stoic teacher who had once been enslaved. He taught that our judgments and choices are ours to work with, even when outcomes are uncertain.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/epictetus/',
    quote: 'Some things are in our control and others not.',
    quoteAttribution: 'Enchiridion, section 1, Elizabeth Carter translation',
    quoteSourceUrl: 'https://classics.mit.edu/Epictetus/epicench.html',
  },
  confucius: {
    bio: 'Confucius (traditionally 551–479 BCE) was a Chinese teacher whose ideas are preserved in the Analects. He connected learning and good character with thoughtful conduct in everyday relationships.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/confucius/',
    quote: 'Learning without thought is labor lost; thought without learning is perilous.',
    quoteAttribution: 'Analects 2.15, James Legge translation',
    quoteSourceUrl: 'https://ctext.org/analects/wei-zheng/zh',
  },
  simone_de_beauvoir: {
    bio: 'Simone de Beauvoir (1908–1986) was a French existentialist philosopher and feminist writer. She explored how freedom and responsibility are lived amid social expectations and other people.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/beauvoir/',
    quote: 'One is not born, but rather becomes, a woman.',
    quoteAttribution: 'The Second Sex, H. M. Parshley translation',
    quoteSourceUrl: 'https://www.penguinrandomhouse.ca/books/576080/the-independent-woman-by-simone-de-beauvoir/9780525563402/excerpt',
  },
  bell_hooks: {
    bio: 'bell hooks (1952–2021) was an American writer, teacher, and cultural critic. She wrote about love and care as practices involving trust, respect, and responsibility.',
    bioSourceUrl: 'https://www.berea.edu/news/remembering-bell-hooks',
    quote: 'we would all love better',
    quoteAttribution: 'All About Love (2000)',
    quoteSourceUrl: 'https://books.google.com/books/about/All_About_Love.html?id=MYim_gaQC2gC',
  },
  john_dewey: {
    bio: 'John Dewey (1859–1952) was an American philosopher and educator. He treated experience as a starting point for inquiry: try something, observe its consequences, and learn from them.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/dewey/',
    quote: 'a process of living and not a preparation for future living',
    quoteAttribution: 'My Pedagogic Creed, Article II (1897)',
    quoteSourceUrl: 'https://en.wikisource.org/wiki/My_Pedagogic_Creed',
  },
  hannah_arendt: {
    bio: 'Hannah Arendt (1906–1975) was a German-born political thinker. She wrote about freedom, action, and the way people begin something new together in a shared world.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/arendt/',
    quote: 'The raison d’être of politics is freedom.',
    quoteAttribution: 'Freedom and Politics (1960)',
    quoteSourceUrl: 'https://static1.squarespace.com/static/55c3972ee4b0632d3480491b/t/5c4bc6e54fa51a7413a5b985/1548469993341/Arendt_FreedomandPolitics.pdf',
  },
  martha_nussbaum: {
    bio: 'Martha Nussbaum (born 1947) is an American philosopher known for the capabilities approach. Her work asks what real opportunities and support people need to live lives they value.',
    bioSourceUrl: 'https://www.law.uchicago.edu/faculty/nussbaum',
    quote: 'What are people able to do and to be?',
    quoteAttribution: 'Constitutions and Capabilities (2007)',
    quoteSourceUrl: 'https://harvardlawreview.org/wp-content/uploads/2007/10/nussbaum.pdf',
  },
  soren_kierkegaard: {
    bio: 'Søren Kierkegaard (1813–1855) was a Danish writer and philosopher. He explored becoming oneself through personal commitment, especially when reflection cannot remove uncertainty.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/kierkegaard/',
    quote: 'Life must be understood backwards … it must be lived forwards.',
    quoteAttribution: 'Adapted translation of Journal JJ:167 (1843)',
    quoteSourceUrl: 'https://homepage.divms.uiowa.edu/~jorgen/kierkegaardquotesource.html',
  },
  laozi: {
    bio: 'Laozi is the traditional figure associated with the Daodejing; his historical identity is uncertain. The text explores simplicity, yielding, and acting in tune with a situation.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/laozi/',
    quote: 'The journey of a thousand li commenced with a single step.',
    quoteAttribution: 'Daodejing, chapter 64, James Legge translation',
    quoteSourceUrl: 'https://www.gutenberg.org/files/216/216-h/216-h.htm',
  },
  john_stuart_mill: {
    bio: 'John Stuart Mill (1806–1873) was a British philosopher and reformer. He defended individuality and freedom to explore different ways of living while considering harm to others.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/mill/',
    quote: 'Over himself, over his own body and mind, the individual is sovereign.',
    quoteAttribution: 'On Liberty, chapter 1 (1859)',
    quoteSourceUrl: 'https://en.wikisource.org/wiki/On_Liberty/Chapter_1',
  },
  iris_murdoch: {
    bio: 'Iris Murdoch (1919–1999) was an Irish-born British novelist and moral philosopher. She argued that moral life begins with patient attention to the reality of other people.',
    bioSourceUrl: 'https://plato.stanford.edu/entries/murdoch/',
    quote: 'just and loving gaze upon an individual reality',
    quoteAttribution: 'The Idea of Perfection (1964)',
    quoteSourceUrl: 'https://plato.stanford.edu/entries/murdoch/',
  },
};

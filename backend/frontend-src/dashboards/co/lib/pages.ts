/**
 * The website pages a Communications Officer edits. This is structure only (which
 * sections exist and how each is edited); every value comes from the server.
 */
export type SectionKind = 'text' | 'rich' | 'cards' | 'paragraphs' | 'tabs' | 'team';
export interface SectionDef { key: string; label: string; kind: SectionKind; help?: string; }
export interface PageDef { slug: string; label: string; icon: string; publicUrl: string; groups: { title: string; sections: SectionDef[] }[]; }

const t = (key: string, label: string, help?: string): SectionDef => ({ key, label, kind: 'text', help });
const r = (key: string, label: string, help?: string): SectionDef => ({ key, label, kind: 'rich', help });

export const PAGES: PageDef[] = [
  { slug: 'home', label: 'Home page', icon: 'fa-house', publicUrl: '/', groups: [
    { title: 'Hero', sections: [r('hero', 'Hero section')] },
    { title: 'Platform overview', sections: [r('overview', 'Platform overview'), r('user_cards', 'User type cards')] },
    { title: 'Highlights', sections: [t('stats', 'Featured statistics line'), r('testimonials', 'Testimonials and success stories')] },
    { title: 'Footer', sections: [t('footer', 'Footer content')] },
  ] },
  { slug: 'about', label: 'About page', icon: 'fa-circle-info', publicUrl: '/about', groups: [
    { title: 'Hero', sections: [t('hero_title', 'Hero title'), t('hero_subtitle', 'Hero subtitle')] },
    { title: 'Mission', sections: [t('mission_heading', 'Mission heading'), t('mission_intro', 'Mission introduction'), { key: 'mission_cards', label: 'Mission cards', kind: 'cards' }] },
    { title: 'Our story', sections: [t('story_heading', 'Story heading'), { key: 'story_paragraphs', label: 'Story paragraphs', kind: 'paragraphs' }] },
    { title: 'What we do', sections: [t('what_we_do_heading', 'What we do heading'), { key: 'what_we_do_tabs', label: 'What we do cards', kind: 'tabs' }] },
    { title: 'Values', sections: [t('values_heading', 'Values heading'), { key: 'values', label: 'Values cards', kind: 'cards' }] },
    { title: 'Team', sections: [t('team_heading', 'Team heading'), t('team_intro', 'Team introduction'), { key: 'team', label: 'Team members', kind: 'team' }] },
    { title: 'Platform statistics', sections: [t('stats_players_label', 'Players label'), t('stats_clubs_label', 'Clubs label'), t('stats_matches_label', 'Matches label'), t('stats_data_scouts_label', 'Data scouts label')] },
    { title: 'Call to action', sections: [t('cta_title', 'Title'), t('cta_text', 'Text'), t('cta_button_text', 'Button text'), t('cta_contact_text', 'Contact button text')] },
  ] },
  { slug: 'how-it-works', label: 'How it works', icon: 'fa-list-ol', publicUrl: '/about', groups: [
    { title: 'Introduction', sections: [t('intro', 'Intro text')] }, { title: 'Guide', sections: [r('steps', 'Step-by-step guide')] },
  ] },
  { slug: 'pricing', label: 'Pricing', icon: 'fa-tags', publicUrl: '/pricing', groups: [
    { title: 'Introduction', sections: [t('intro', 'Intro text')] },
    { title: 'Plans', sections: [r('plan_desc', 'Plan descriptions'), r('token_desc', 'Token pricing')] },
    { title: 'Questions', sections: [r('faqs', 'Frequently asked questions')] },
  ] },
  { slug: 'competitions', label: 'Competitions page', icon: 'fa-trophy', publicUrl: '/competitions', groups: [
    { title: 'Hero', sections: [t('hero_title', 'Hero title'), t('intro', 'Hero text')] },
    { title: 'Call to action', sections: [t('cta_title', 'Title'), t('cta_text', 'Text'), t('cta_button_text', 'Button text')] },
  ] },
  { slug: 'players', label: 'Players directory', icon: 'fa-user-group', publicUrl: '/browse', groups: [
    { title: 'Directory', sections: [t('intro', 'Page intro'), t('search_prompt', 'Search prompt')] },
  ] },
  { slug: 'clubs', label: 'Clubs directory', icon: 'fa-shield-halved', publicUrl: '/browse?tab=clubs', groups: [
    { title: 'Directory', sections: [t('intro', 'Page intro')] },
  ] },
  { slug: 'contact', label: 'Contact page', icon: 'fa-envelope', publicUrl: '/contact', groups: [
    { title: 'Contact details', sections: [t('address', 'Physical address'), t('email', 'Contact email'), t('hours', 'Support hours')] },
    { title: 'Message', sections: [r('message', 'General message')] },
  ] },
  { slug: 'legal', label: 'Terms and legal', icon: 'fa-scale-balanced', publicUrl: '/terms-privacy', groups: [
    { title: 'Legal documents', sections: [r('terms', 'Terms and conditions'), r('privacy', 'Privacy policy'), r('disclaimer', 'Disclaimer')] },
  ] },
];

/** Field layout of each structured (list) section. `lines` fields hold one item per line. */
export const LIST_FIELDS: Record<Exclude<SectionKind, 'text' | 'rich' | 'paragraphs'>, { key: string; label: string; kind: 'input' | 'area' | 'lines' | 'image'; help?: string }[]> = {
  cards: [{ key: 'icon', label: 'Icon', kind: 'input', help: 'Font Awesome name, e.g. fa-shield-halved' }, { key: 'title', label: 'Title', kind: 'input' }, { key: 'desc', label: 'Description', kind: 'area' }],
  tabs: [
    { key: 'label', label: 'Tab label', kind: 'input' }, { key: 'icon', label: 'Icon', kind: 'input', help: 'Font Awesome name' },
    { key: 'heading', label: 'Heading', kind: 'input' }, { key: 'points', label: 'Points', kind: 'lines', help: 'One point per line' },
    { key: 'cta', label: 'Button link', kind: 'input', help: 'e.g. /register?role=player' },
  ],
  team: [{ key: 'name', label: 'Name', kind: 'input' }, { key: 'role', label: 'Role', kind: 'input' }, { key: 'bio', label: 'Short bio', kind: 'area' }, { key: 'photo_url', label: 'Photo', kind: 'image' }],
};

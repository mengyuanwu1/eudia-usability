import { DOMAINS, type Domain, type DomainSummaries } from './studyApi';
import './OnboardingGap.css';

export type CurrentSelfDraft = {
  essay: string;
  domains: DomainSummaries;
};

export type QuadrantGapDraft = {
  alignment: Record<Domain, number>;
  largestGap: string;
};

type SharedProps = {
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
};

const DOMAIN_DETAILS: Record<Domain, { short: string; color: string; angle: number }> = {
  'Work & Learning': { short: 'Work', color: '#277f93', angle: -135 },
  'Leisure & Enjoyment': { short: 'Leisure', color: '#bd8550', angle: -45 },
  Relationships: { short: 'Relationships', color: '#9b6da5', angle: 45 },
  'Growth & Well-being': { short: 'Growth', color: '#4e9a72', angle: 135 },
};

function isRating(value: number | undefined): value is number {
  return Number.isInteger(value) && value !== undefined && value >= 1 && value <= 5;
}

/** Least aligned areas represent the largest gaps; ties keep the four-area order. */
export function rankedDomains(alignment: Partial<Record<Domain, number>>): Domain[] {
  return DOMAINS.filter((domain) => isRating(alignment[domain]))
    .sort((left, right) => alignment[left]! - alignment[right]! ||
      DOMAINS.indexOf(left) - DOMAINS.indexOf(right));
}

type CurrentSelfProps = SharedProps & {
  value: CurrentSelfDraft;
  onChange: (value: CurrentSelfDraft) => void;
};

export function CurrentSelfWriteScreen({ value, onChange, busy, onBack, onNext }: CurrentSelfProps) {
  return <>
    <p className="eyebrow">Current realistic self · write</p>
    <h2>Where are you today?</h2>
    <p className="lead">Think about your life as it is now, with its strengths, demands, and limits. Describe it in your own words.</p>
    <label className="field">
      <span className="field-label">Your current life</span>
      <textarea className="textarea lined" value={value.essay} onChange={(event) => onChange({ ...value, essay: event.target.value })} placeholder="Right now, my life looks like…" />
    </label>
    <div className="actions">
      <button className="btn" disabled={!value.essay.trim() || busy} onClick={onNext}>{busy ? 'Saving and organizing…' : 'Save and continue to four areas'}</button>
      <button className="btn ghost" disabled={busy} onClick={onBack}>Back</button>
    </div>
  </>;
}

export function CurrentSelfDomainsScreen({ value, onChange, busy, onBack, onNext }: CurrentSelfProps) {
  const complete = value.essay.trim() && DOMAINS.every((domain) => value.domains[domain]?.trim());
  return <>
    <p className="eyebrow">Current realistic self · four areas</p>
    <h2>Look across four areas</h2>
    <p className="lead">Review each area after your writeup. Edit any draft until it sounds like you, and add what is missing.</p>
    <div className="domain-grid">
      {DOMAINS.map((domain, index) => <div className="domain-card" key={domain}>
        <span className="domain-number">{index + 1}</span>
        <label className="field">
          <span className="field-label">{domain}</span>
          <textarea className="textarea" value={value.domains[domain] ?? ''} onChange={(event) => onChange({ ...value, domains: { ...value.domains, [domain]: event.target.value } })} placeholder={`Currently, in ${domain.toLowerCase()}…`} />
        </label>
      </div>)}
    </div>
    <div className="actions">
      <button className="btn" disabled={!complete || busy} onClick={onNext}>{busy ? 'Saving…' : 'Save and continue to your values map'}</button>
      <button className="btn ghost" disabled={busy} onClick={onBack}>Back</button>
    </div>
  </>;
}

export function QuadrantGapScreen({ value, onChange, busy, onBack, onNext, suggesting = false, suggestionError }: SharedProps & {
  value: QuadrantGapDraft;
  onChange: (value: QuadrantGapDraft) => void;
  suggesting?: boolean;
  suggestionError?: string;
}) {
  const ranking = rankedDomains(value.alignment);
  const complete = ranking.length === DOMAINS.length;
  const summary = DOMAINS.map((domain) => `${domain}: ${value.alignment[domain] || 'not rated'} out of 5`).join('; ');
  const changeRating = (domain: Domain, rating: number) => {
    const alignment = { ...value.alignment, [domain]: rating };
    onChange({ ...value, alignment, largestGap: rankedDomains(alignment)[0] ?? '' });
  };
  return <>
    <p className="eyebrow">Onboarding · ACT values bullseye</p>
    <h2>See the space between now and your best possible self.</h2>
    <p className="lead">Eudia suggests how closely each area of your current life reflects the direction you described. Adjust any rating to fit your experience.</p>
    {suggesting && <p className="gap-suggestion-status" role="status">Eudia is comparing your two reflections and suggesting ratings…</p>}
    {suggestionError && <p className="gap-suggestion-error" role="alert">Eudia could not suggest ratings automatically. You can set each rating yourself. {suggestionError}</p>}
    <div className="gap-panel">
      <div className="gap-bullseye-wrap">
        <svg className="gap-bullseye" viewBox="0 0 240 240" role="img" aria-label={`Values bullseye. Closer to the center means closer to your chosen direction. ${summary}`}>
          <path d="M120 120 L0 120 L0 0 L120 0 Z" fill="#eef8fa" />
          <path d="M120 120 L120 0 L240 0 L240 120 Z" fill="#fcf6ec" />
          <path d="M120 120 L240 120 L240 240 L120 240 Z" fill="#f8f2fa" />
          <path d="M120 120 L120 240 L0 240 L0 120 Z" fill="#eff8f2" />
          {[24, 48, 72, 96].map((radius) => <circle key={radius} cx="120" cy="120" r={radius} fill="none" stroke="#bed5d7" strokeWidth="1" />)}
          <line x1="120" y1="0" x2="120" y2="240" stroke="#abc8ca" />
          <line x1="0" y1="120" x2="240" y2="120" stroke="#abc8ca" />
          <circle cx="120" cy="120" r="8" fill="#fafeff" stroke="#5caea9" strokeWidth="2" />
          {DOMAINS.map((domain) => {
            const rating = value.alignment[domain];
            if (!rating || rating < 1 || rating > 5) return null;
            const detail = DOMAIN_DETAILS[domain];
            const radians = detail.angle * Math.PI / 180;
            const distance = 20 + (5 - rating) * 18;
            const x = 120 + Math.cos(radians) * distance;
            const y = 120 + Math.sin(radians) * distance;
            return <g key={domain}>
              <line x1="120" y1="120" x2={x} y2={y} stroke={detail.color} strokeWidth="2" strokeDasharray="4 4" opacity=".7" />
              <circle cx={x} cy={y} r="8" fill={detail.color} stroke="white" strokeWidth="2" />
            </g>;
          })}
        </svg>
        <div className="gap-chart-labels" aria-hidden="true">
          <span>Work</span><span>Leisure</span><span>Growth</span><span>Relationships</span>
        </div>
        <p className="gap-chart-hint">Closer to center = closer to your chosen direction</p>
      </div>
      <div className="gap-ratings">
        {DOMAINS.map((domain) => <fieldset className="gap-rating" key={domain}>
          <legend><span className="gap-domain-dot" style={{ background: DOMAIN_DETAILS[domain].color }} />{domain}</legend>
          <div className="gap-scale" role="group" aria-label={`${domain} alignment rating`}>
            {[1, 2, 3, 4, 5].map((rating) => <label key={rating}>
              <input type="radio" name={`gap-${domain}`} value={rating} checked={value.alignment[domain] === rating} onChange={() => changeRating(domain, rating)} />
              <span>{rating}</span>
            </label>)}
          </div>
          <div className="gap-scale-ends"><span>Far away</span><span>Very close</span></div>
        </fieldset>)}
      </div>
    </div>
    <section className="gap-ranking" aria-labelledby="gap-ranking-title">
      <h3 id="gap-ranking-title">Your areas, ranked by gap</h3>
      <p>Areas farther from your chosen direction appear first. Adjusting a rating updates this order.</p>
      {ranking.length ? <ol className="gap-ranking-list" aria-live="polite">
        {ranking.map((domain, index) => <li key={domain} className="gap-ranking-row">
          <span className="gap-ranking-number">{index + 1}</span>
          <span className="gap-ranking-domain"><span className="gap-domain-dot" style={{ background: DOMAIN_DETAILS[domain].color }} />{domain}</span>
          <span className="gap-ranking-rating">{value.alignment[domain]} / 5 aligned</span>
        </li>)}
      </ol> : <p className="gap-ranking-empty">The ranking will appear after the suggested ratings arrive or you choose them.</p>}
    </section>
    <div className="actions">
      <button className="btn" disabled={!complete || busy} onClick={onNext}>{busy ? 'Saving…' : 'Save and continue to calendar'}</button>
      <button className="btn ghost" disabled={busy} onClick={onBack}>Back</button>
    </div>
  </>;
}

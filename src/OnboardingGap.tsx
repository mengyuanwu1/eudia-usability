import { useId, useRef, useState, type DragEvent } from 'react';
import { DOMAINS, type Domain, type DomainSummaries, type QuadrantGapActions } from './studyApi';
import './OnboardingGap.css';

export type CurrentSelfDraft = {
  essay: string;
  domains: DomainSummaries;
};

export type QuadrantGapDraft = {
  alignment: Record<Domain, number>;
  largestGap: string;
  suggestedAlignment?: Record<Domain, number>;
  insights?: Partial<Record<Domain, { gap: string; actionDirection?: string }>>;
  editedGaps?: Partial<Record<Domain, string>>;
  importanceOrder?: Domain[];
  actions?: QuadrantGapActions;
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

/** A saved priority order can be absent on older runs. */
export function orderedByImportance(order?: readonly Domain[]): Domain[] {
  const seen = new Set<Domain>();
  const chosen = (order ?? []).filter((domain) => {
    if (!DOMAINS.includes(domain) || seen.has(domain)) return false;
    seen.add(domain);
    return true;
  });
  return [...chosen, ...DOMAINS.filter((domain) => !seen.has(domain))];
}

type CurrentSelfProps = SharedProps & {
  value: CurrentSelfDraft;
  onChange: (value: CurrentSelfDraft) => void;
};

export function CurrentSelfWriteScreen({ value, onChange, busy, onBack, onNext }: CurrentSelfProps) {
  return <>
    <p className="eyebrow">Current realistic self · write</p>
    <h2>Where are you today?</h2>
    <p className="lead">Think about your life as it is now, with its strengths, demands, and limits. Include any steps you are already taking toward the life you described.</p>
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

function GapField({ domain, answer, suggestion, suggesting, busy, onChange, onRequest }: {
  domain: Domain;
  answer: string;
  suggestion?: string;
  suggesting: boolean;
  busy: boolean;
  onChange: (answer: string) => void;
  onRequest?: () => void;
}) {
  const [view, setView] = useState<'write' | 'suggestion' | 'collapsed'>('write');
  const editor = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const showing = view === 'suggestion';
  return <div className="gap-details">
    <div className="gap-details-head">
      <button type="button" className="gap-details-toggle" aria-expanded={view !== 'collapsed'}
        aria-controls={id} onClick={() => setView(view === 'collapsed' ? 'write' : 'collapsed')}>
        <span>Most important gap in this area<span className="sr-only"> for {domain}</span></span>
      </button>
      <button type="button" className="gap-help" aria-expanded={showing}
        aria-controls={`${id}-suggestion`} disabled={busy || (!suggestion && !suggesting && !onRequest)}
        onClick={() => {
          if (!showing && !suggestion && !suggesting) onRequest?.();
          setView(showing ? 'write' : 'suggestion');
        }}>
        {showing ? 'Hide' : 'Ask Eudia'}
        <span className="sr-only">{showing ? ' suggestion' : ' to suggest a gap'} for {domain}</span>
      </button>
    </div>
    {view === 'collapsed' && <div className="gap-details-preview">{answer.trim() || 'Add your own description'}</div>}
    <div id={id} hidden={view === 'collapsed'}>
      <div id={`${id}-suggestion`} className="gap-help-preview" hidden={!showing} aria-live="polite">
        {showing && (suggestion ? <>
          <strong>Eudia’s suggestion</strong>
          <p>{suggestion}</p>
          {answer !== suggestion && <button type="button" className="gap-help" disabled={busy}
            onClick={() => {
              onChange(suggestion);
              setView('write');
              editor.current?.focus();
            }}>{answer.trim() ? 'Replace my text' : 'Use suggestion'}</button>}
        </> : suggesting ? 'Eudia is looking at your reflections…' : 'No suggestion available. You can still write your own.')}
      </div>
      <label className="gap-details-edit">
        <span className="sr-only">Most important gap in {domain}</span>
        <textarea ref={editor} className="textarea" value={answer} required
          onChange={(event) => onChange(event.target.value)} disabled={busy}
          placeholder="What feels missing?" maxLength={500} />
      </label>
    </div>
  </div>;
}

export function QuadrantGapScreen({ value, onChange, busy, onBack, onNext, suggesting = false, suggestionError, onRefreshSuggestions }: SharedProps & {
  value: QuadrantGapDraft;
  onChange: (value: QuadrantGapDraft) => void;
  suggesting?: boolean;
  suggestionError?: string;
  onRefreshSuggestions?: () => void;
}) {
  const [draggingDomain, setDraggingDomain] = useState<Domain | null>(null);
  const [dropTarget, setDropTarget] = useState<Domain | null>(null);
  const [moveAnnouncement, setMoveAnnouncement] = useState('');
  const ranking = rankedDomains(value.alignment);
  const complete = ranking.length === DOMAINS.length && DOMAINS.every((domain) => value.editedGaps?.[domain]?.trim());
  const summary = DOMAINS.map((domain) => `${domain}: ${value.alignment[domain] || 'not rated'} out of 5`).join('; ');
  const importanceOrder = orderedByImportance(value.importanceOrder);
  const changeRating = (domain: Domain, rating: number) => {
    const alignment = { ...value.alignment, [domain]: rating };
    onChange({ ...value, alignment, largestGap: rankedDomains(alignment)[0] ?? '', actions: undefined });
  };
  const moveDomain = (source: Domain, target: Domain, control?: HTMLButtonElement) => {
    const oldIndex = importanceOrder.indexOf(source);
    const newIndex = importanceOrder.indexOf(target);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    const nextOrder = [...importanceOrder];
    nextOrder.splice(oldIndex, 1);
    nextOrder.splice(newIndex, 0, source);
    onChange({ ...value, importanceOrder: nextOrder, actions: undefined });
    setMoveAnnouncement(`${source} is now priority ${newIndex + 1} of ${DOMAINS.length}.`);
    if (control) requestAnimationFrame(() => {
      const card = control.closest('.gap-rating-card');
      if (!card?.isConnected) return;
      const nextControl = control.disabled ? card.querySelector<HTMLButtonElement>('button:enabled') : control;
      nextControl?.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    });
  };
  const startDrag = (event: DragEvent<HTMLSpanElement>, domain: Domain) => {
    if (busy) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', domain);
    setDraggingDomain(domain);
  };
  const allowDrop = (event: DragEvent<HTMLDivElement>, domain: Domain) => {
    if (!draggingDomain || draggingDomain === domain) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget(domain);
  };
  const endDrag = () => {
    setDraggingDomain(null);
    setDropTarget(null);
  };
  const changeGap = (domain: Domain, gap: string) => {
    onChange({ ...value, editedGaps: { ...value.editedGaps, [domain]: gap }, actions: undefined });
  };
  return <>
    <p className="eyebrow gap-map-label">Onboarding · ACT values bullseye</p>
    <h2 className="gap-map-title">See the space between now and your best possible self.</h2>
    <div className="gap-importance-heading">
      <strong>Put what matters most to you first.</strong>
      <span>Use the arrows to reorder the areas. Your 1–5 ratings stay with each area.</span>
    </div>
    {suggesting && <p className="gap-suggestion-status" role="status">Eudia is preparing your values map…</p>}
    {suggestionError && <p className="gap-suggestion-error" role="alert">Eudia could not prepare the values map. You can fill it yourself. {suggestionError}{onRefreshSuggestions && <button type="button" className="gap-retry-button" disabled={busy || suggesting} onClick={onRefreshSuggestions}>Try again</button>}</p>}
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
        <div className="gap-importance-list" role="list" aria-label="Life areas in importance order">
        {importanceOrder.map((domain, index) => <div
          className={`gap-rating-card${draggingDomain === domain ? ' is-dragging' : ''}${dropTarget === domain ? ' is-drop-target' : ''}`}
          key={domain}
          role="listitem"
          onDragEnter={(event) => allowDrop(event, domain)}
          onDragOver={(event) => allowDrop(event, domain)}
          onDragLeave={() => setDropTarget((target) => target === domain ? null : target)}
          onDrop={(event) => {
            event.preventDefault();
            const source = draggingDomain;
            if (source && source !== domain) moveDomain(source, domain);
            endDrag();
          }}
        >
          <div className="gap-rating-card-head">
            <span className="gap-importance-number">Priority {index + 1}</span>
            <strong className="gap-rating-title"><span className="gap-domain-dot" style={{ background: DOMAIN_DETAILS[domain].color }} />{domain}</strong>
          </div>
          <div className="gap-reorder-controls" role="group" aria-label={`Reorder ${domain}`}>
            <span className="gap-drag-handle" draggable={!busy} aria-hidden="true"
              onDragStart={(event) => startDrag(event, domain)} onDragEnd={endDrag}>
              <span>⠿</span> Drag
            </span>
            <button type="button" className="gap-reorder-button" disabled={busy || index === 0}
              onClick={(event) => moveDomain(domain, importanceOrder[index - 1], event.currentTarget)}
              aria-label={`Move up ${domain}`}><span aria-hidden="true">↑</span> Move up</button>
            <button type="button" className="gap-reorder-button" disabled={busy || index === importanceOrder.length - 1}
              onClick={(event) => moveDomain(domain, importanceOrder[index + 1], event.currentTarget)}
              aria-label={`Move down ${domain}`}><span aria-hidden="true">↓</span> Move down</button>
          </div>
          <fieldset className="gap-rating">
            <legend>How aligned does this area feel?</legend>
            <div className="gap-scale" role="group" aria-label={`${domain} alignment rating`}>
              {[1, 2, 3, 4, 5].map((rating) => <label key={rating}>
                <input type="radio" name={`gap-${domain}`} value={rating} checked={value.alignment[domain] === rating} onChange={() => changeRating(domain, rating)} />
                <span>{rating}</span>
              </label>)}
            </div>
            <div className="gap-scale-ends"><span>Far away</span><span>Very close</span></div>
          </fieldset>
          <GapField domain={domain} answer={value.editedGaps?.[domain] ?? ''}
            suggestion={value.insights?.[domain]?.gap} suggesting={suggesting} busy={busy}
            onChange={(answer) => changeGap(domain, answer)} onRequest={onRefreshSuggestions} />
        </div>)}
        </div>
        <p className="sr-only" role="status" aria-live="polite">{moveAnnouncement}</p>
      </div>
    </div>
    {!complete && <p className="gap-completion-hint">Rate each area and describe its most important gap to continue.</p>}
    <div className="actions">
      <button className="btn" disabled={!complete || busy} onClick={onNext}>{busy ? 'Saving…' : 'Save and continue to calendar'}</button>
      <button className="btn ghost" disabled={busy} onClick={onBack}>Back</button>
    </div>
  </>;
}

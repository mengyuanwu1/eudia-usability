import { useState, type DragEvent } from 'react';
import type { QuadrantGapActions, RankedActionItem } from './studyApi';
import './OnboardingActions.css';

const IDS = ['action-1', 'action-2', 'action-3', 'action-4', 'action-5'];

export function orderedActions(value: QuadrantGapActions | undefined): RankedActionItem[] {
  const saved = new Map((value?.userInput ?? []).map((item) => [item.id, item]));
  return IDS.map((id, index) => {
    const item = saved.get(id);
    const proposed = value?.modelPredict?.find((candidate) => candidate.id === id);
    return { id, text: item?.text ?? proposed?.text ?? '', rank: item?.rank ?? index + 1 };
  }).sort((left, right) => left.rank - right.rank || IDS.indexOf(left.id) - IDS.indexOf(right.id))
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

export function OnboardingActionsScreen({ value, onChange, busy, suggesting, suggestionError, onRetry, onBack, onNext }: {
  value: QuadrantGapActions;
  onChange: (value: QuadrantGapActions) => void;
  busy: boolean;
  suggesting: boolean;
  suggestionError?: string;
  onRetry: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginal, setEditingOriginal] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const items = orderedActions(value);
  const complete = items.length === 5 && items.every((item) => item.text.trim().length > 0);
  const updateText = (id: string, text: string) => onChange({
    ...value,
    userInput: items.map((item) => item.id === id ? { ...item, text } : item),
  });
  const editItem = (item: RankedActionItem) => {
    if (busy || suggesting) return;
    setEditingOriginal(item.text);
    setEditingId(item.id);
  };
  const moveItem = (source: string, target: string) => {
    const from = items.findIndex((item) => item.id === source);
    const to = items.findIndex((item) => item.id === target);
    if (from < 0 || to < 0 || from === to) return;
    const reordered = [...items];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    onChange({ ...value, userInput: reordered.map((item, index) => ({ ...item, rank: index + 1 })) });
    setAnnouncement(`Action moved to rank ${to + 1} of 5.`);
  };
  const startDrag = (event: DragEvent<HTMLButtonElement>, id: string) => {
    if (busy || suggesting) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    setDraggingId(id);
  };
  const endDrag = () => { setDraggingId(null); setDropTarget(null); };

  return <>
    <p className="eyebrow">Onboarding · aligned actions</p>
    <h2>Which actions fit the life you want to build?</h2>
    <p className="lead">Put these five possibilities in the order you would most want to try. Double-click an action to edit it.</p>
    {suggesting && <p className="gap-suggestion-status" role="status">Eudia is drafting five possibilities from your reflections and values map…</p>}
    {suggestionError && <p className="gap-suggestion-error" role="alert">Eudia could not draft the actions. You can write five yourself. {suggestionError} <button type="button" className="gap-retry-button" disabled={busy || suggesting} onClick={onRetry}>Try again</button></p>}
    <div className="action-list" role="list" aria-label="Actions in your preferred order">
      {items.map((item, index) => <div key={item.id} role="listitem"
        className={`action-card${draggingId === item.id ? ' is-dragging' : ''}${dropTarget === item.id ? ' is-drop-target' : ''}`}
        onDragOver={(event) => {
          if (!draggingId || draggingId === item.id) return;
          event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropTarget(item.id);
        }}
        onDrop={(event) => { event.preventDefault(); if (draggingId) moveItem(draggingId, item.id); endDrag(); }}>
        <div className="action-card-content">
          {editingId === item.id ? <label className="action-text-label">
            <span className="sr-only">Edit action at rank {index + 1}</span>
            <textarea className="textarea" value={item.text} onChange={(event) => updateText(item.id, event.target.value)}
              onBlur={() => setEditingId(null)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  updateText(item.id, editingOriginal);
                  setEditingId(null);
                }
              }}
              autoFocus disabled={busy} maxLength={500} placeholder="Write an action that fits your direction" />
          </label> : <button type="button" className="action-text-preview"
            disabled={busy || suggesting}
            aria-label={`Action at rank ${index + 1}: ${item.text || 'blank'}. Double-click or press Enter to edit.`}
            onDoubleClick={() => editItem(item)}
            onClick={(event) => { if (event.detail === 0) editItem(item); }}
            onPointerUp={(event) => { if (event.pointerType === 'touch' || event.pointerType === 'pen') editItem(item); }}
            title="Double-click to edit">{item.text || <span className="action-text-placeholder">Double-click to write an action</span>}</button>}
          <div className="gap-reorder-controls">
            <button type="button" className="gap-reorder-button gap-drag-handle" draggable={!busy && !suggesting}
              onDragStart={(event) => startDrag(event, item.id)} onDragEnd={endDrag}
              disabled={busy || suggesting} aria-label={`Drag action ${index + 1} to change its rank`} title="Drag to reorder">⠿</button>
            <button type="button" className="gap-reorder-button" disabled={busy || suggesting || index === 0}
              onClick={() => moveItem(item.id, items[index - 1].id)} aria-label={`Move action ${index + 1} up`} title="Move up">↑</button>
            <button type="button" className="gap-reorder-button" disabled={busy || suggesting || index === 4}
              onClick={() => moveItem(item.id, items[index + 1].id)} aria-label={`Move action ${index + 1} down`} title="Move down">↓</button>
          </div>
        </div>
      </div>)}
    </div>
    <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    <div className="actions">
      <button className="btn" disabled={!complete || busy || suggesting} onClick={onNext}>{busy ? 'Saving…' : 'Save actions and continue to calendar'}</button>
      <button className="btn ghost" disabled={busy} onClick={onBack}>Back</button>
    </div>
  </>;
}

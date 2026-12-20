import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Thumb } from './EvaluationView.tsx';

export interface PickerItem {
  id: string;
  name: string;
  sub: string;
  image: string;
  color?: string;
}

/** A searchable combobox over a list of items. */
export function ItemPicker({
  items,
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  items: PickerItem[];
  value: string | null;
  onChange: (id: string | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const selected = useMemo(() => items.find((i) => i.id === value) ?? null, [items, value]);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
    const out: PickerItem[] = [];
    for (const it of items) {
      const hay = `${it.name} ${it.sub}`.toLowerCase();
      if (terms.every((t) => hay.includes(t))) out.push(it);
      if (out.length >= 60) break;
    }
    return out;
  }, [items, text]);

  useEffect(() => setActive(0), [text]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const pick = (it: PickerItem) => {
    onChange(it.id);
    setText('');
    setOpen(false);
  };

  return (
    <div className="picker" ref={wrap}>
      <div className="picker-field">
        {selected && !open && <Thumb src={selected.image} />}
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          autoFocus={autoFocus}
          value={open ? text : (selected?.name ?? '')}
          placeholder={placeholder ?? 'Search…'}
          style={selected && !open && selected.color ? { color: selected.color } : undefined}
          onFocus={() => {
            setOpen(true);
            setText('');
          }}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && matches[active]) {
              e.preventDefault();
              pick(matches[active]);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setOpen(false);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        {selected && (
          <button className="picker-clear" aria-label="Clear" onClick={() => onChange(null)} tabIndex={-1}>
            ×
          </button>
        )}
      </div>
      {open && (
        <ul className="picker-list" id={listId} role="listbox">
          {matches.length === 0 && <li className="muted picker-none">No matches</li>}
          {matches.map((it, i) => (
            <li
              key={it.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(it);
              }}
            >
              <Thumb src={it.image} />
              <span className="picker-name" style={it.color ? { color: it.color } : undefined}>
                {it.name}
              </span>
              <span className="picker-sub">{it.sub}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

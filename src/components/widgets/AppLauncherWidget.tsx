import { useMemo, useState } from 'react';
import {
  Activity,
  AppWindow,
  Calculator,
  Code2,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  Globe,
  Music,
  Pin,
  Plus,
  Search,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import { useDesktop } from '../../state/desktopStore';
import type { AppShortcut } from '../../types/spatial';

type CategoryFilter = 'all' | 'pinned' | 'installed' | 'system' | 'custom';

export function renderShortcutIcon(shortcut: AppShortcut, size = 16) {
  if (shortcut.iconDataUrl) {
    return <img src={shortcut.iconDataUrl} alt="" />;
  }
  switch (shortcut.iconKey) {
    case 'folder':
      return <Folder size={size} />;
    case 'terminal':
      return <Terminal size={size} />;
    case 'code':
      return <Code2 size={size} />;
    case 'globe':
      return <Globe size={size} />;
    case 'file-text':
      return <FileText size={size} />;
    case 'settings':
      return <Settings size={size} />;
    case 'calculator':
      return <Calculator size={size} />;
    case 'activity':
      return <Activity size={size} />;
    case 'music':
      return <Music size={size} />;
    case 'git-branch':
      return <GitBranch size={size} />;
    default:
      return <AppWindow size={size} />;
  }
}

export function AppLauncherWidget() {
  const {
    shortcuts,
    launchShortcut,
    togglePinShortcut,
    addCustomShortcut,
    pickNativeShortcut,
    isElectron,
  } = useDesktop();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shortcuts.filter((item) => {
      if (category === 'pinned' && !item.pinnedToDock) return false;
      if (category !== 'all' && category !== 'pinned' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.target.toLowerCase().includes(q)
      );
    });
  }, [shortcuts, query, category]);

  const handleAddSubmit = () => {
    const trimmedName = name.trim();
    const trimmedTarget = target.trim();
    if (!trimmedName || !trimmedTarget) return;
    const isUrl = /^(https?|ms-settings):/i.test(trimmedTarget);
    addCustomShortcut({
      name: trimmedName,
      subtitle: isUrl ? trimmedTarget : 'Custom Shortcut',
      category: 'custom',
      target: trimmedTarget,
      targetType: isUrl ? 'url' : 'path',
      iconKey: isUrl ? 'globe' : 'app-window',
      pinnedToDock: true,
    });
    setName('');
    setTarget('');
    setAdding(false);
  };

  return (
    <div className="launcher-widget">
      <div className="launcher-top">
        <div className="launcher-search-wrap">
          <Search size={13} className="launcher-search-icon" />
          <input
            type="text"
            className="launcher-search"
            placeholder="Search apps, tools, shortcuts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search apps and shortcuts"
          />
        </div>
        <button
          type="button"
          className={`icon-btn ${adding ? 'is-active' : ''}`}
          title="Add custom shortcut"
          aria-label="Add custom shortcut"
          onClick={() => setAdding((v) => !v)}
        >
          {adding ? <X size={14} /> : <Plus size={14} />}
        </button>
      </div>

      {adding && (
        <div className="add-shortcut-form">
          <input
            type="text"
            placeholder="Name (e.g. Blender, Notion)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            type="text"
            placeholder="Path (C:\...\app.exe) or URL (https://...)"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddSubmit();
            }}
          />
          <div className="add-shortcut-actions">
            <button
              type="button"
              className="subtle-btn"
              onClick={() => void pickNativeShortcut()}
              title={isElectron ? 'Browse for .exe or .lnk' : 'Available in Electron'}
            >
              <FolderOpen size={12} />
              Browse .exe
            </button>
            <button type="button" className="subtle-btn is-primary" onClick={handleAddSubmit}>
              Add
            </button>
          </div>
        </div>
      )}

      <div className="launcher-cats" role="tablist" aria-label="Shortcut categories">
        {(['all', 'pinned', 'installed', 'system', 'custom'] as CategoryFilter[]).map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={`cat-pill ${category === cat ? 'is-active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat.charAt(0).toUpperCase() + cat.slice(1)}
          </button>
        ))}
      </div>

      <div className="launcher-grid">
        {filtered.map((shortcut) => (
          <div key={shortcut.id} className="app-tile">
            <button
              type="button"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                flex: 1,
                minWidth: 0,
                textAlign: 'left',
              }}
              onClick={() => void launchShortcut(shortcut)}
              title={`Launch ${shortcut.name}`}
            >
              <span className="app-tile-icon" style={shortcut.accent ? { color: shortcut.accent } : undefined}>
                {renderShortcutIcon(shortcut, 15)}
              </span>
              <span className="app-tile-meta">
                <div className="app-tile-name">{shortcut.name}</div>
                <div className="app-tile-sub">{shortcut.subtitle}</div>
              </span>
            </button>
            <button
              type="button"
              className={`app-pin-btn ${shortcut.pinnedToDock ? 'is-pinned' : ''}`}
              title={shortcut.pinnedToDock ? 'Unpin from dock' : 'Pin to dock'}
              aria-label={shortcut.pinnedToDock ? `Unpin ${shortcut.name}` : `Pin ${shortcut.name}`}
              onClick={(e) => {
                e.stopPropagation();
                togglePinShortcut(shortcut.id);
              }}
            >
              <Pin size={11} />
            </button>
          </div>
        ))}
        {filtered.length === 0 && (
          <div style={{ gridColumn: 'span 2', color: 'var(--text-muted)', fontSize: 11.5, padding: '16px 4px', textAlign: 'center' }}>
            No shortcuts match “{query}”
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Check, CheckSquare, FileText, Plus, Trash2 } from 'lucide-react';
import { useDesktop } from '../../state/desktopStore';

export function NotesWidget() {
  const { notes, addNote, updateNote, deleteNote } = useDesktop();
  const [activeId, setActiveId] = useState(notes[0]?.id ?? '');
  const [newTask, setNewTask] = useState('');

  const activeNote = notes.find((n) => n.id === activeId) ?? notes[0];
  if (!activeNote) return null;

  const toggleChecklistItem = (itemId: string) => {
    updateNote(activeNote.id, {
      checklist: activeNote.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item
      ),
    });
  };

  const updateChecklistText = (itemId: string, text: string) => {
    updateNote(activeNote.id, {
      checklist: activeNote.checklist.map((item) =>
        item.id === itemId ? { ...item, text } : item
      ),
    });
  };

  const addChecklistItem = () => {
    const trimmed = newTask.trim();
    if (!trimmed) return;
    updateNote(activeNote.id, {
      checklist: [
        ...activeNote.checklist,
        { id: `item-${Date.now()}`, text: trimmed, done: false },
      ],
    });
    setNewTask('');
  };

  const removeChecklistItem = (itemId: string) => {
    updateNote(activeNote.id, {
      checklist: activeNote.checklist.filter((item) => item.id !== itemId),
    });
  };

  return (
    <div className="notes-widget">
      <div className="notes-tabs">
        {notes.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`note-tab ${n.id === activeNote.id ? 'is-active' : ''}`}
            onClick={() => setActiveId(n.id)}
          >
            {n.title || 'Untitled'}
          </button>
        ))}
        <button
          type="button"
          className="icon-btn"
          title="New note"
          aria-label="New note"
          onClick={addNote}
          style={{ width: 22, height: 22, flexShrink: 0 }}
        >
          <Plus size={12} />
        </button>
      </div>

      <div className="notes-toolbar">
        <input
          type="text"
          className="note-title-input"
          value={activeNote.title}
          onChange={(e) => updateNote(activeNote.id, { title: e.target.value })}
          aria-label="Note title"
        />
        <button
          type="button"
          className={`icon-btn ${activeNote.mode === 'checklist' ? 'is-active' : ''}`}
          title={activeNote.mode === 'checklist' ? 'Switch to text note' : 'Switch to checklist'}
          aria-label="Toggle checklist mode"
          onClick={() =>
            updateNote(activeNote.id, {
              mode: activeNote.mode === 'checklist' ? 'text' : 'checklist',
            })
          }
        >
          {activeNote.mode === 'checklist' ? <CheckSquare size={13} /> : <FileText size={13} />}
        </button>
        {notes.length > 1 && (
          <button
            type="button"
            className="icon-btn"
            title="Delete note"
            aria-label="Delete note"
            onClick={() => deleteNote(activeNote.id)}
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>

      {activeNote.mode === 'text' ? (
        <textarea
          className="note-textarea"
          value={activeNote.body}
          onChange={(e) => updateNote(activeNote.id, { body: e.target.value })}
          placeholder="Write spatial notes here…"
          aria-label="Note body"
        />
      ) : (
        <>
          <div className="checklist-list">
            {activeNote.checklist.map((item) => (
              <div key={item.id} className="checklist-row">
                <button
                  type="button"
                  className={`checklist-check ${item.done ? 'is-done' : ''}`}
                  aria-label={item.done ? 'Mark incomplete' : 'Mark complete'}
                  onClick={() => toggleChecklistItem(item.id)}
                >
                  {item.done && <Check size={10} strokeWidth={3} />}
                </button>
                <input
                  type="text"
                  className={`checklist-input ${item.done ? 'is-done' : ''}`}
                  value={item.text}
                  onChange={(e) => updateChecklistText(item.id, e.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 18, height: 18 }}
                  aria-label="Remove task"
                  onClick={() => removeChecklistItem(item.id)}
                >
                  <Trash2 size={10} />
                </button>
              </div>
            ))}
          </div>
          <div className="checklist-add">
            <input
              type="text"
              placeholder="Add checklist item…"
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addChecklistItem();
              }}
            />
            <button type="button" className="subtle-btn" onClick={addChecklistItem} style={{ height: 26, padding: '0 8px' }}>
              Add
            </button>
          </div>
        </>
      )}
    </div>
  );
}

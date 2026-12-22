import { useState } from 'react';

type Op = '+' | '-' | '*' | '/';

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? Number.NaN : a / b;
  }
}

export function CalculatorWidget() {
  const [display, setDisplay] = useState('0');
  const [prev, setPrev] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [expr, setExpr] = useState('');
  const [resetNext, setResetNext] = useState(false);

  const pushDigit = (d: string) => {
    if (resetNext || display === '0' || display === 'Error') {
      setDisplay(d === '.' ? '0.' : d);
      setResetNext(false);
    } else {
      if (d === '.' && display.includes('.')) return;
      setDisplay(display + d);
    }
  };

  const applyOp = (nextOp: Op) => {
    const val = Number(display);
    if (!Number.isFinite(val)) return;
    if (prev !== null && op && !resetNext) {
      const res = compute(prev, val, op);
      if (!Number.isFinite(res)) {
        setDisplay('Error');
        setPrev(null);
        setOp(null);
        setExpr('');
        return;
      }
      const rounded = Number(res.toPrecision(10));
      setPrev(rounded);
      setDisplay(String(rounded));
      setExpr(`${rounded} ${nextOp}`);
    } else {
      setPrev(val);
      setExpr(`${val} ${nextOp}`);
    }
    setOp(nextOp);
    setResetNext(true);
  };

  const evaluate = () => {
    if (prev === null || !op) return;
    const val = Number(display);
    const res = compute(prev, val, op);
    if (!Number.isFinite(res)) {
      setDisplay('Error');
    } else {
      const rounded = Number(res.toPrecision(10));
      setDisplay(String(rounded));
      setExpr(`${prev} ${op} ${val} =`);
    }
    setPrev(null);
    setOp(null);
    setResetNext(true);
  };

  const clear = () => {
    setDisplay('0');
    setPrev(null);
    setOp(null);
    setExpr('');
    setResetNext(false);
  };

  const toggleSign = () => {
    if (display === '0' || display === 'Error') return;
    setDisplay(display.startsWith('-') ? display.slice(1) : `-${display}`);
  };

  const percent = () => {
    const val = Number(display);
    if (!Number.isFinite(val)) return;
    setDisplay(String(Number((val / 100).toPrecision(10))));
  };

  return (
    <div className="calc-widget">
      <div className="calc-display">
        <div className="calc-expr">{expr || ' '}</div>
        <div className="calc-val">{display}</div>
      </div>

      <div className="calc-grid">
        <button type="button" className="calc-key is-op" onClick={clear}>
          AC
        </button>
        <button type="button" className="calc-key is-op" onClick={toggleSign}>
          ±
        </button>
        <button type="button" className="calc-key is-op" onClick={percent}>
          %
        </button>
        <button type="button" className="calc-key is-op" onClick={() => applyOp('/')}>
          ÷
        </button>

        {['7', '8', '9'].map((d) => (
          <button key={d} type="button" className="calc-key" onClick={() => pushDigit(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="calc-key is-op" onClick={() => applyOp('*')}>
          ×
        </button>

        {['4', '5', '6'].map((d) => (
          <button key={d} type="button" className="calc-key" onClick={() => pushDigit(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="calc-key is-op" onClick={() => applyOp('-')}>
          −
        </button>

        {['1', '2', '3'].map((d) => (
          <button key={d} type="button" className="calc-key" onClick={() => pushDigit(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="calc-key is-op" onClick={() => applyOp('+')}>
          +
        </button>

        <button type="button" className="calc-key is-span2" onClick={() => pushDigit('0')}>
          0
        </button>
        <button type="button" className="calc-key" onClick={() => pushDigit('.')}>
          .
        </button>
        <button type="button" className="calc-key is-eq" onClick={evaluate}>
          =
        </button>
      </div>
    </div>
  );
}

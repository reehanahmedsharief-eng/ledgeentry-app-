import { useState } from 'react';
import { ChevronLeft, ChevronRight, Palette, ArrowUpRight } from 'lucide-react';
import { GuideAvatarView, type GuideStyle } from './GuideAvatar';
import { GUIDE_STEPS, stepIndexFor, type GuideTarget } from './guideContent';

export function GuidePanel({ style, name, context, onClose, onNavigate, onCustomize }: {
  style: GuideStyle; name: string; context?: string | null; onClose: () => void;
  onNavigate: (t: GuideTarget) => void; onCustomize: () => void;
}) {
  const [step, setStep] = useState(() => stepIndexFor(context ?? null));
  const s = GUIDE_STEPS[step];

  return (
    <div className="overlay guide gp-overlay">
      <div className="overlay-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="gp-head-ava"><GuideAvatarView style={style} size={40} /></span>
          <div>
            <h2 style={{ fontSize: 18 }}>{name}</h2>
            <div className="muted" style={{ fontSize: 12 }}>Your guide to LedgeEntry</div>
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><ChevronLeft size={18} /></button>
      </div>

      <div className="overlay-body gp-body">
        <div className="gp-tour">
          <div className="gp-step-card">
            <div className="gp-step-ava"><GuideAvatarView style={style} size={70} speaking /></div>
            <div className="gp-step-count">Step {step + 1} of {GUIDE_STEPS.length}</div>
            <h3 className="gp-step-title">{s.title}</h3>
            <p className="gp-step-body">{s.body}</p>
            <div className="gp-step-actions">
              <button className="btn" disabled={step === 0} onClick={() => setStep((v) => Math.max(0, v - 1))}>
                <ChevronLeft size={15} style={{ verticalAlign: -2 }} /> Back
              </button>
              {s.target ? (
                <button className="btn primary" onClick={() => { onNavigate(s.target!); onClose(); }}>
                  Show me <ArrowUpRight size={15} style={{ verticalAlign: -2 }} />
                </button>
              ) : null}
              <button className="btn" disabled={step === GUIDE_STEPS.length - 1} onClick={() => setStep((v) => Math.min(GUIDE_STEPS.length - 1, v + 1))}>
                Next <ChevronRight size={15} style={{ verticalAlign: -2 }} />
              </button>
            </div>
          </div>
          <div className="gp-jump">
            {GUIDE_STEPS.map((g, i) => (
              <button key={g.key} className={`chip ${i === step ? 'active' : ''}`} onClick={() => setStep(i)}>{g.title}</button>
            ))}
          </div>
          <button className="gp-customize" onClick={onCustomize}><Palette size={14} /> Change my name &amp; look</button>
        </div>
        <div style={{ height: 20 }} />
      </div>
    </div>
  );
}

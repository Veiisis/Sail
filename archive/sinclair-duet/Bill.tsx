function SinclairBill() {
  const [second, setSecond] = useState(false);
  return (
    <button className="sinclair-bill" type="button" aria-pressed={second} onClick={() => setSecond((value) => !value)} aria-label="Flip Sinclair’s playbill" title="Flip Sinclair’s playbill">
 <span className="sc-print" aria-hidden="true"><span className="sc-scene"></span><span className="sc-flash"></span></span>
 <span className="sc-billing" aria-hidden="true">
  <span className="sc-act"><span>Act I</span><span>Act II</span></span>
  <span className="sc-title"><span>Henry &amp; Savannah</span><span>Audience Participation</span></span>
  <span className="sc-cue"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 8a9 9 0 0 1 16 1M4 2v6h6M20 16a9 9 0 0 1-16-1m16 7v-6h-6"/></svg> Flip card</span>
 </span>
</button>
  );
}

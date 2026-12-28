// Project: Via Nostra
// File: frontend/components/AgreementSheet.tsx
// Purpose: The rental agreement itself, shared by the renter's copy and the staff copy.
//          Printing hides the menus. DRAFT WORDING: have a lawyer review it before real
//          customers sign it.

const PRINT_STYLE = `@media print {
  header, footer, .subnav, .section-head, .no-print { display: none !important; }
}`;

const CONDITIONS = [
  'Only the renter named here may drive the car, with a valid driving licence.',
  'The renter keeps to the traffic laws and pays fines, tolls and parking charges from the rental.',
  'The car is returned to the same hub, on time, in the condition received and with the same fuel level.',
  'Any accident, damage, theft or breakdown is reported to the hub at once, and to the police where required.',
  'Damage found at return may be taken from the deposit, with a written reason.',
  'The Via Nostra Terms and Conditions and Rental Rules also apply.',
];

export default function AgreementSheet({ details }: { details: Array<[string, string]> }) {
  return (
    <div className="form-panel">
      <style>{PRINT_STYLE}</style>
      <p className="hint no-print">Print with your browser (Ctrl+P, or Cmd+P on a Mac).</p>
      <h2>Via Nostra rental agreement</h2>
      <dl className="kv">
        {details.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <h3>Conditions</h3>
      <ol>
        {CONDITIONS.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ol>

      <h3>At hand-over</h3>
      <p>Renter&rsquo;s ID number: ______________________</p>
      <p>Driving licence number: ______________________</p>
      <p>Odometer (km): ____________ Fuel level (%): ____________</p>
      <p>Existing damage: ________________________________________</p>

      <h3>Signatures</h3>
      <p style={{ marginTop: 32 }}>Renter: ______________________ Date: ____________</p>
      <p style={{ marginTop: 32 }}>Hub staff: ______________________ Date: ____________</p>
    </div>
  );
}

// File: frontend/components/AgreementSheet.tsx
// END OF FILE
// Project: Via Nostra
// File: frontend/components/DateSearch.tsx
// Purpose: The big search box: where, pick-up date and return date. It opens the
//          Browse page with only the cars that are free on those dates.

import { todayIso } from '@/lib/format';
import './search.css';

export default function DateSearch({
  city = '',
  startDate = '',
  endDate = '',
}: {
  city?: string;
  startDate?: string;
  endDate?: string;
}) {
  const today = todayIso();

  return (
    <form className="hero-search" method="get" action="/cars">
      <div>
        <label htmlFor="hs-city">Where</label>
        <input id="hs-city" name="city" type="text" defaultValue={city} placeholder="City" />
      </div>
      <div>
        <label htmlFor="hs-start">Pick-up</label>
        <input id="hs-start" name="startDate" type="date" min={today} defaultValue={startDate} />
      </div>
      <div>
        <label htmlFor="hs-end">Return</label>
        <input id="hs-end" name="endDate" type="date" min={startDate || today} defaultValue={endDate} />
      </div>
      <button type="submit" className="btn btn-primary">
        Search cars
      </button>
    </form>
  );
}

// File: frontend/components/DateSearch.tsx
// END OF FILE
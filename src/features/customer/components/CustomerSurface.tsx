import { createContext, type ReactNode } from 'react';
import type { Industry } from '../../storeManagement/storeManagement.api';
import { customerStyle } from '../customerDesign';
import '../customer-design.css';

export const StoreIndustry = createContext<Industry | undefined>(undefined);

export function CustomerSurface({ industry, className, children }: {
  industry?: Industry; className: string; children: ReactNode;
}) {
  return <StoreIndustry.Provider value={industry}>
    <div className={className} data-industry={industry ?? 'OTHER'} style={customerStyle(industry)} lang="en">
      {children}
    </div>
  </StoreIndustry.Provider>;
}

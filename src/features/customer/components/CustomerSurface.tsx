import { createContext, type ReactNode } from 'react';
import type { Industry } from '../../storeManagement/storeManagement.api';
import { useTranslate } from '../../../i18n/LanguageProvider';
import { customerStyle } from '../customerDesign';

export const StoreIndustry = createContext<Industry | undefined>(undefined);

export function CustomerSurface({ industry, className, children }: {
  industry?: Industry; className: string; children: ReactNode;
}) {
  const t = useTranslate();
  return <StoreIndustry.Provider value={industry}>
    <div className={className} data-industry={industry ?? 'OTHER'} style={customerStyle(industry)} lang={t.language}>
      {children}
    </div>
  </StoreIndustry.Provider>;
}

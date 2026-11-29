import type { ReactNode } from 'react';
import StoreManagementGate from '../../../../components/StoreManagementGate';

export default function ManagementLayout({ children }: { children: ReactNode }) {
  return <StoreManagementGate section="products" title="Termékkezelés zárolva" message="Nincs jogosultságod a bolt termékeinek megtekintéséhez vagy kezeléséhez a kezelőfelületen.">{children}</StoreManagementGate>;
}

import type { UserStatus } from '../../../types/users';

export function AccountStatusBadge({status}:{status:UserStatus}) {
  const style=status==='Active'?'border-[#CCE4D3] bg-[#EAF6EE] text-[#286342]':
    status==='Pending Activation'?'border-[#EADBA9] bg-[#FFF8E4] text-[#89651C]':
    'border-[#EBD7D3] bg-[#FBEEEB] text-[#95564C]';
  return <span className={`inline-flex items-center whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium ${style}`}>{status}</span>;
}

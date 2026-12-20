import {
  type IconName,
  IconButtonComponent,
  IconButton,
} from '@/core/index.js';

export function SidebarIcon(
  icon: IconName,
  label: string,
): IconButtonComponent {
  return IconButton(icon, label).size(40).iconSize(20);
}

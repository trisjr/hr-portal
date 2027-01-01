import type { MeDto } from '@hr-portal/contract';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';

import { ChoiceRow } from '@/components/FormField';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useColorScheme, type ColorSchemePreference } from '@/lib/theme';
import { useMe } from '@/session';
import { AgentTokens } from './AgentTokens';
import { ClickUpSyncSwitch } from './ClickUpSyncSwitch';

/** Khung một mục của trang: tên và mô tả bên trái, nội dung bên phải; trang hẹp thì xếp chồng. */
function SettingsSection({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 py-6 first:pt-0 @3xl:grid-cols-[16rem_minmax(0,1fr)] @3xl:gap-8"
    >
      <div>
        <h2 id={headingId} className="text-lg leading-snug">
          {title}
        </h2>
        <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Cùng hook với menu tài khoản, nên hai nơi luôn hiện một giá trị. */
function AppearanceSection() {
  const { preference, systemScheme, setPreference } = useColorScheme();
  const options: [value: ColorSchemePreference, label: string][] = [
    ['system', `System (${systemScheme === 'dark' ? 'Dark' : 'Light'})`],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ];
  return (
    <SettingsSection title="Appearance" description="Saved in this browser only.">
      <RadioGroup
        value={preference}
        onValueChange={(value) => setPreference(value as ColorSchemePreference)}
        aria-label="Appearance"
        className="gap-2 sm:grid-cols-3"
      >
        {options.map(([value, label]) => (
          <ChoiceRow key={value} label={label} selected={preference === value} className="bg-card p-3">
            <RadioGroupItem value={value} />
          </ChoiceRow>
        ))}
      </RadioGroup>
    </SettingsSection>
  );
}

/** Token cá nhân (GLOSSARY) của người xem; chỉ dựng khi server bật MCP và người xem có hồ sơ nhân viên, nên lúc khác không gọi API token. */
function AgentsSection() {
  return (
    <SettingsSection
      title="AI agents"
      description="Let Claude Code or GitHub Copilot in VS Code read and add your logwork. Each agent connects with its own personal token."
    >
      <AgentTokens />
    </SettingsSection>
  );
}

/** Sync ClickUp (GLOSSARY) của người xem; chỉ dựng khi server bật bản lưu ClickUp và người xem có hồ sơ nhân viên, nên lúc khác không gọi API sync. */
function ClickUpSection() {
  return (
    <SettingsSection
      title="ClickUp"
      description="Copies your logwork to your Unit's ClickUp Folder, one task per project each week."
    >
      <ClickUpSyncSwitch />
    </SettingsSection>
  );
}

interface Integration {
  name: string;
  description: string;
  on: boolean;
  /** Trang làm việc liên quan; chỉ có khi kết nối đang bật và người xem vào được trang đó. */
  link?: { to: string; label: string };
}

function integrationsFor(me: MeDto): Integration[] {
  const clickUp = me.clickUpArchiveEnabled === true;
  const timesheet = me.timesheetSyncEnabled === true;
  return [
    {
      name: 'ClickUp archive',
      description: "Copies each person's logwork to their Unit's ClickUp Folder, for people who turned it on.",
      on: clickUp,
      link: clickUp ? { to: '/admin/don-vi', label: 'Units' } : undefined,
    },
    {
      name: 'AI agents (MCP)',
      description: "Lets a person's AI agent read and write their own logwork.",
      on: me.logworkMcpEnabled === true,
    },
    {
      name: 'SharePoint timesheet',
      description: 'Copies punch times and worked hours to SharePoint every day at 23:00.',
      on: timesheet,
      link: timesheet && me.can.adminRights ? { to: '/admin/xuat-cong', label: 'Export timesheet' } : undefined,
    },
  ];
}

/** Kết nối hệ thống (GLOSSARY), chỉ đọc: bật tắt nằm ở biến môi trường của server. */
function CompanySection() {
  const me = useMe();
  return (
    <SettingsSection title="Company" description="Connections shared by the whole company. Only the system operator can turn these on or off.">
      <ul className="divide-y rounded-md border bg-card">
        {integrationsFor(me).map(({ name, description, on, link }) => (
          <li key={name} className="px-3.5 py-3">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[0.9375rem] leading-snug">{name}</h3>
              <Badge variant={on ? 'success' : 'outline'}>{on ? 'On' : 'Off'}</Badge>
            </div>
            <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">{description}</p>
            {link !== undefined && (
              <Button asChild variant="link" className="-mb-3 h-11 px-0 md:-mb-2 md:h-9">
                <Link to={link.to}>{link.label}</Link>
              </Button>
            )}
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

/** `/cai-dat`: Cài đặt cá nhân của người xem, mở được với mọi người đã đăng nhập. */
export function SettingsPage() {
  const me = useMe();
  return (
    <section>
      <PageHeader title="Settings" />
      <div className="@container divide-y">
        <AppearanceSection />
        {me.employee !== null && me.logworkMcpEnabled === true && <AgentsSection />}
        {me.employee !== null && me.clickUpArchiveEnabled === true && <ClickUpSection />}
        {me.can.manageHrData && <CompanySection />}
      </div>
    </section>
  );
}

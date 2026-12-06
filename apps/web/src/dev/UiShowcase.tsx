import { useState } from 'react';

import { ChoiceRow, FormField } from '@/components/FormField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Textarea } from '@/components/ui/textarea';

/**
 * Trang xem thử các thành phần Enterprise Design System (chỉ chạy ở dev `/ui-showcase.html`).
 */
export function UiShowcase() {
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState('one');

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 p-6">
      <PageHeader
        title="HR Portal UI Kit"
        badge={<Badge variant="primary">Enterprise</Badge>}
        description="Tuesday, 01/12/2026"
        actions={
          <Button variant="outline" size="sm">
            Yesterday's report
          </Button>
        }
      />

      <section className="flex flex-col gap-3" aria-label="Buttons and badges">
        <h2 className="text-base font-semibold">Buttons & Badges</h2>
        <div className="flex flex-wrap gap-2.5">
          <Button>Approve</Button>
          <Button variant="outline">Recheck</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="destructive">Reject</Button>
          <Button variant="ghost">Skip</Button>
          <Button disabled>Disabled</Button>
          <Button
            size="lg"
            loading={loading}
            onClick={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 1200);
            }}
          >
            Check-in
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="primary">Open</Badge>
          <Badge variant="success">Approved</Badge>
          <Badge variant="warning">12 min late</Badge>
          <Badge variant="destructive">Rejected</Badge>
          <Badge variant="info">Missing logwork</Badge>
          <Badge variant="outline">Not open yet</Badge>
        </div>
      </section>

      <section aria-label="Form">
        <Card className="py-5">
          <CardHeader className="px-5">
            <CardTitle>Proxy punch form</CardTitle>
            <CardDescription>Test selection states and validation errors</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 px-5">
            <RadioGroup value={mode} onValueChange={setMode} aria-label="Scope" className="grid gap-2.5 sm:grid-cols-2">
              <ChoiceRow label="1 employee (overwrites existing)" selected={mode === 'one'}>
                <RadioGroupItem value="one" />
              </ChoiceRow>
              <ChoiceRow label="Company-wide (fills empty only)" selected={mode === 'all'}>
                <RadioGroupItem value="all" />
              </ChoiceRow>
            </RadioGroup>
            <FormField label="Time" required error="Select a time no later than now">
              <Input type="time" defaultValue="08:12" />
            </FormField>
          </CardContent>
          <CardFooter className="px-5">
            <Button>Record proxy punch</Button>
          </CardFooter>
        </Card>
      </section>

      <section className="flex flex-col gap-4" aria-label="Tables">
        <h2 className="text-base font-semibold">Data Tables</h2>
        <DataTable
          caption="Pending requests"
          stack
          columns={['Requester', 'Request type', 'Date', 'Shift', '']}
          rows={[
            ['Nguyễn Văn Ánh', <Badge key="b1" variant="destructive">Missing punch</Badge>, '27/11/2026', 'Morning', <a key="a1" href="#x">View</a>],
            ['Trần Thị Thu Hương', <Badge key="b2" variant="warning">Late grace</Badge>, '28/11/2026', 'Afternoon', <a key="a2" href="#x">View</a>],
          ]}
        />
      </section>

      <section className="flex flex-col gap-4" aria-label="States">
        <h2 className="text-base font-semibold">States & Alerts</h2>
        <EmptyState title="No requests pending your approval">New requests will appear here when submitted.</EmptyState>
        <ErrorState onRetry={() => undefined}>Server did not respond. Check your network and try again.</ErrorState>
        <LoadingState variant="report" />
        <Alert variant="destructive">
          <AlertTitle>Failed to update attendance record</AlertTitle>
          <AlertDescription>Click again to retry.</AlertDescription>
        </Alert>
      </section>

      <Dialog>
        <DialogTrigger asChild>
          <Button variant="destructive">Open reject dialog</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject request</DialogTitle>
            <DialogDescription>Note will be sent to the requester (optional).</DialogDescription>
          </DialogHeader>
          <FormField label="Rejection note">
            <Textarea placeholder="Enter a reason for rejection..." />
          </FormField>
          <DialogFooter>
            <Button variant="destructive">Confirm rejection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

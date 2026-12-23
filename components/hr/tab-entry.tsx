"use client";

import { Info } from "@/components/info";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { HR_ENTRY } from "@/lib/constants";
import type { HrEntryField, HrEntryRow, HrEntryTab } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { saveHrEntry } from "@/lib/actions/hr-entry";
import { entryExampleCsv, readEntryCsv, readEntryRow } from "@/lib/hr/tab-entry";
import { readSheetFile, SHEET_ACCEPT } from "@/lib/hr/sheet-file";

type FileRead = { name: string; rows: HrEntryRow[]; found: string[]; ignored: string[]; dropped: string[]; notes: string[] };

function Problems({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <Alert variant="error" className="px-3">
      <AlertDescription className="text-inherit">
        <p className="font-medium">Not saved:</p>
        <ul className="mt-1 list-disc pl-5">
          {list.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function FieldBox({ tab, f }: { tab: HrEntryTab; f: HrEntryField }) {
  const id = `hr-${tab}-${f.key}`;
  return (
    <div className={`grid gap-1.5 ${f.kind === "long" ? "sm:col-span-2" : ""}`}>
      <Label htmlFor={id}>
        {f.label}
        {f.required ? <span className="text-red-700">*</span> : null}
        {f.hint ? <span className="font-normal text-muted-foreground">({f.hint})</span> : null}
      </Label>
      {f.kind === "long" ? (
        <Textarea id={id} name={f.key} maxLength={600} />
      ) : f.kind === "choice" ? (
        <NativeSelect id={id} name={f.key} defaultValue="" className="w-full">
          <NativeSelectOption value="">Choose</NativeSelectOption>
          {(f.options || []).map((o) => <NativeSelectOption key={o} value={o}>{o}</NativeSelectOption>)}
        </NativeSelect>
      ) : f.kind === "date" ? (
        <Input id={id} name={f.key} type="date" />
      ) : (
        <Input id={id} name={f.key} inputMode={f.kind === "text" ? undefined : "decimal"} maxLength={120} autoComplete="off" />
      )}
    </div>
  );
}

/**
 * The button on an HR tab that opens its form and its CSV upload, with the example file. The file is read here in the
 * browser: only the tab's own columns are sent, so a CNIC column stays on this computer. Nothing is saved until Save.
 */
export function TabEntry({ tab, period, periodLabel }: { tab: HrEntryTab; period: string; periodLabel: string }) {
  const spec = HR_ENTRY[tab];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState("");
  const [file, setFile] = useState<FileRead | null>(null);
  const [replace, setReplace] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [pending, start] = useTransition();
  const example = useMemo(() => "data:text/csv;charset=utf-8," + encodeURIComponent(entryExampleCsv(tab)), [tab]);

  function send(rows: HrEntryRow[], asList: boolean, after: () => void) {
    setDone("");
    setProblems([]);
    start(async () => {
      const res = await saveHrEntry(tab, period, rows, asList);
      if (!res.ok) {
        setProblems([res.error]);
        return;
      }
      const parts = [res.added ? `${res.added} added` : "", res.updated ? `${res.updated} updated` : ""].filter(Boolean);
      setDone(`Saved for ${periodLabel}: ${parts.join(", ") || "no change"}.`);
      after();
      router.refresh();
    });
  }

  function onForm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const res = readEntryRow(tab, (f) => String(data.get(f.key) ?? ""));
    if (!res.ok) {
      setDone("");
      setProblems(res.problems);
      return;
    }
    send([res.row], false, () => setFormKey((k) => k + 1));
  }

  async function onPick(f: File | undefined) {
    setFile(null);
    setDone("");
    setProblems([]);
    if (!f) return;
    const sheet = await readSheetFile(f);
    if (!sheet.ok) {
      setProblems([sheet.problem]);
      return;
    }
    const res = readEntryCsv(tab, sheet.text);
    if (!res.ok) setProblems(res.problems);
    else setFile({ name: f.name, rows: res.rows, found: res.found, ignored: res.ignored, dropped: res.dropped, notes: res.notes });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setProblems([]);
          setDone("");
          setFile(null);
          setReplace(false);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{spec.title}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{spec.title} · {periodLabel}</DialogTitle>
          <DialogDescription>
            {spec.help} A blank box or cell leaves that figure as it is; write 0 to clear a number. Nothing is saved until you press Save.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          defaultValue="form"
          onValueChange={() => {
            setProblems([]);
            setDone("");
          }}
        >
          <TabsList>
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="file">File upload</TabsTrigger>
          </TabsList>

          <TabsContent value="form">
            <form key={formKey} onSubmit={onForm} className="mt-2 grid gap-3 sm:grid-cols-2">
              {spec.fields.map((f) => <FieldBox key={f.key} tab={tab} f={f} />)}
              <div className="sm:col-span-2">
                <Button type="submit" disabled={pending}>
                  {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                  {pending ? "Saving…" : "Save"}
                </Button>
              </div>
            </form>
          </TabsContent>

          <TabsContent value="file">
            <div className="mt-2 grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor={`hr-${tab}-file`}>File (Excel .xlsx or .csv; the first sheet is read)</Label>
                <Input id={`hr-${tab}-file`} type="file" accept={SHEET_ACCEPT} onChange={(e) => onPick(e.target.files?.[0])} />
              </div>
              {spec.list ? (
                <Label>
                  <Checkbox checked={replace} onCheckedChange={(v) => setReplace(!!v)} />
                  Replace the whole list with this file
                </Label>
              ) : null}
              {file ? (
                <Card size="sm">
                  <CardContent>
                    <p className="font-medium">Read: {file.name}, {file.rows.length} row{file.rows.length === 1 ? "" : "s"}</p>
                    <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                      <li>Columns read: {file.found.join(", ")}</li>
                      {file.ignored.length ? <li>Columns not used: {file.ignored.join(", ")}</li> : null}
                      {file.dropped.length ? <li>Left on this computer, never sent: {file.dropped.join(", ")}</li> : null}
                      {file.notes.map((n, i) => <li key={i}>{n}</li>)}
                      {spec.list && replace ? <li className="text-amber-700">Saving removes what is on the list now and keeps only these rows.</li> : null}
                    </ul>
                    <Button className="mt-3" disabled={pending} onClick={() => send(file.rows, replace, () => setFile(null))}>
                      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                      {pending ? "Saving…" : spec.list && replace ? "Save and replace" : "Save"}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Example file</p>
                  <a href={example} download={`hr-${tab}-example.csv`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Download example
                  </a>
                </div>
                <p className="mt-1 text-muted-foreground"><Info label="How this works">One row each, headings in one row near the top. Headings with * are needed; leave out any other column you do not want to change. The names below are made up.</Info></p>
                <Card className="mt-2 py-0">
                  <CardContent className="px-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {spec.fields.map((f) => (
                            <TableHead key={f.key} className="whitespace-nowrap">
                              {f.label}
                              {f.required ? <span className="text-red-700"> *</span> : null}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {spec.example.map((r, i) => (
                          <TableRow key={i}>
                            {r.map((c, j) => <TableCell key={j} className="text-xs">{c || <span className="text-muted-foreground">blank</span>}</TableCell>)}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>
        </Tabs>

        <Problems list={problems} />
        {done ? (
          <Alert variant="success" className="px-3">
            <AlertDescription className="text-inherit">{done}</AlertDescription>
          </Alert>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

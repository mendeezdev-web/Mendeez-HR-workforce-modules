"use client";

import { Info } from "@/components/info";
import { LoadingStatus } from "@/components/loading/loading-status";
import { BARCODE_EXAMPLE_CSV, MAX_BARCODE_DESIGNS } from "@/lib/constants";
import type { BarcodeCheck, BarcodeLeft, BarcodeLine } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { checkBarcodeDemand, raiseBarcodeDemand } from "@/lib/actions/outlet-demand";
import { readBarcodeList } from "@/lib/stock-request-rules";

const num = new Intl.NumberFormat("en-PK");
const EXAMPLE = "data:text/csv;charset=utf-8," + encodeURIComponent(BARCODE_EXAMPLE_CSV);

type Checked = Extract<BarcodeCheck, { ok: true }>;

/**
 * Ask the warehouse for stock by barcode: upload a CSV of barcodes and quantities, or scan / paste them. The list is
 * read here, checked against the stock list on the server (which says what each barcode is), and only then sent. It is
 * saved as an ordinary stock request, the same as one picked on the stock page.
 */
export function BarcodeDemand({ shop, shopName }: { shop: string; shopName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [lines, setLines] = useState<BarcodeLine[] | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [left, setLeft] = useState<BarcodeLeft[]>([]);
  const [priority, setPriority] = useState("normal");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  function clear() {
    setLines(null);
    setChecked(null);
    setProblems([]);
    setLeft([]);
  }

  function check(source: string) {
    clear();
    const read = readBarcodeList(source);
    if (!read.ok) {
      setProblems(read.problems);
      return;
    }
    start(async () => {
      const res = await checkBarcodeDemand(shop, read.lines);
      if (!res.ok) {
        setProblems([res.error]);
        setLeft(res.left || []);
        return;
      }
      // only what the warehouse holds is sent: the cut-down quantities, without the barcodes it has none of
      setLines(res.rows.map((r) => ({ bc: r.bc, qty: r.qty })));
      setLeft(res.left);
      setChecked(res);
    });
  }

  async function onPick(f: File | undefined) {
    clear();
    setFileName(f?.name || "");
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) {
      setProblems(["Choose a .csv or .txt file. In Excel: File > Save as > CSV (comma delimited)."]);
      return;
    }
    const content = await f.text();
    setText(content.slice(0, 60000));
    check(content);
  }

  function send() {
    if (!lines) return;
    start(async () => {
      const res = await raiseBarcodeDemand(shop, lines, priority, note);
      if (!res.ok) {
        setChecked(null);
        setProblems([res.error]);
        return;
      }
      setOpen(false);
      router.push(`/outlets/demand?shop=${encodeURIComponent(res.shop)}&e=raised`);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          clear();
          setText("");
          setFileName("");
          setNote("");
          setPriority("normal");
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Upload barcodes</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ask for stock by barcode · {shopName}</DialogTitle>
          <DialogDescription>
            Upload a file of barcodes and quantities, or scan or paste them below. Each barcode is checked against what the warehouse holds and shown to you before anything is sent. A barcode the warehouse has none of is left out, and a quantity above what it holds is cut down to that.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="barcode-file">File (.csv)</Label>
              <a href={EXAMPLE} download="barcode-request-example.csv" className={buttonVariants({ variant: "outline", size: "sm" })}>Download example</a>
            </div>
            <Input id="barcode-file" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => onPick(e.target.files?.[0])} />
            <p className="text-muted-foreground"><Info label="How this works">Two columns: Barcode and Quantity. A missing quantity means 1, and the same barcode on several lines adds up. At most {MAX_BARCODE_DESIGNS} designs in one request.</Info></p>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="barcode-text">Or scan or paste, one barcode a line</Label>
            <Textarea
              id="barcode-text"
              rows={5}
              className="field-sizing-fixed max-h-48 font-mono"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (lines || problems.length) clear();
              }}
              placeholder={"1000000000011,2\n1000000000028\n1000000000035,6"}
            />
            <div>
              <Button type="button" variant="outline" size="sm" disabled={pending || !text.trim()} onClick={() => check(text)}>
                {pending && !checked ? "Checking…" : "Check the list"}
              </Button>
            </div>
            {pending && !checked ? <LoadingStatus kind="work" text="Checking the list against the warehouse stock…" /> : null}
          </div>

          {problems.length ? (
            <Alert variant="error">
              <AlertDescription className="text-inherit">
                <p className="font-medium">Nothing was sent{fileName ? ` from ${fileName}` : ""}:</p>
                <ul className="mt-1 list-disc pl-5">
                  {problems.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          {left.length ? (
            <Alert variant="warning">
              <AlertDescription className="text-inherit">
                <p className="font-medium">{num.format(left.length)} barcode{left.length === 1 ? " is" : "s are"} not available and {left.length === 1 ? "is" : "are"} left out of the request:</p>
                <ul className="mt-1 max-h-32 list-disc overflow-auto pl-5">
                  {left.map((l) => (
                    <li key={l.bc}>
                      <span className="font-mono text-xs">{l.bc}</span>{l.name ? ` · ${l.name}` : ""}: {l.why === "none" ? "the warehouse holds none" : "not in the stock list (no stock anywhere, or a wrong barcode)"}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          {checked ? (
            <>
              <p className="font-medium">
                {num.format(checked.pieces)} piece{checked.pieces === 1 ? "" : "s"} · {num.format(checked.rows.length)} barcode{checked.rows.length === 1 ? "" : "s"} · {num.format(checked.designs)} design{checked.designs === 1 ? "" : "s"}
              </p>
              <div className="max-h-64 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Barcode</TableHead>
                      <TableHead>Design</TableHead>
                      <TableHead>Colour</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead className="text-right">Asked</TableHead>
                      <TableHead className="text-right">Warehouse</TableHead>
                      <TableHead className="text-right">Will send</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {checked.rows.map((r) => (
                      <TableRow key={r.bc}>
                        <TableCell className="font-mono text-xs">{r.bc}</TableCell>
                        <TableCell>{r.name}{r.name !== r.design ? <span className="block text-xs text-muted-foreground">{r.design}</span> : null}</TableCell>
                        <TableCell>{r.colour || "—"}</TableCell>
                        <TableCell>{r.size}</TableCell>
                        <TableCell className="text-right tabular-nums">{num.format(r.asked)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num.format(r.avail)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {num.format(r.qty)}
                          {r.qty < r.asked ? <span className="block text-xs whitespace-normal text-amber-700">Only {num.format(r.avail)} piece{r.avail === 1 ? " is" : "s are"} available. You can request a maximum of {num.format(r.avail)} piece{r.avail === 1 ? "" : "s"}.</span> : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="barcode-priority">Priority</Label>
                  <NativeSelect id="barcode-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full">
                    <NativeSelectOption value="normal">Normal</NativeSelectOption>
                    <NativeSelectOption value="urgent">Urgent</NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="barcode-note">Note (optional)</Label>
                  <Input id="barcode-note" value={note} maxLength={240} onChange={(e) => setNote(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" onClick={send} disabled={pending}>
                  {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                  {pending ? "Sending…" : "Send request"}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

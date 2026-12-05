/*-----------------------------------------------------------------------------
FILE        : JSON_EXPORT.INC
INFO        : Structured (JSON Lines) export of the simulator state, one line
              per clock cycle, for the student-friendly web frontend.
              Enabled by setting the environment variable FREESS_JSON=<file>.
              This code ONLY READS the simulator state: it must be called
              before dump_pipeline() (which releases IWB entries).
              Included at the end of superscalar.c (needs its globals).
-----------------------------------------------------------------------------*/

static FILE *JSONOUT = NULL;

static void json_str(FILE *f, const char *s)
{
   fputc('"', f);
   for (; *s; ++s) {
      unsigned char c = (unsigned char)*s;
      if (c == '"' || c == '\\') { fputc('\\', f); fputc(c, f); }
      else if (c == '\n') fputs("\\n", f);
      else if (c < 0x20) fprintf(f, "\\u%04x", c);
      else fputc(c, f);
   }
   fputc('"', f);
}

/* -1 / -2 are "not applicable" / "not yet known" in the simulator: map to null */
static void json_int_or_null(FILE *f, int v)
{
   if (v < 0) fputs("null", f); else fprintf(f, "%d", v);
}

static void json_instr_static(FILE *f, Instruction *ip)
{
   char regs[64];
   print_lregs_args(ip, regs, "");
   fprintf(f, "{\"op\":");
   json_str(f, OPNAME[ip->opcode]);
   fprintf(f, ",\"opcode\":%d,\"args\":", ip->opcode);
   json_str(f, regs);
   fprintf(f, ",\"fu\":");
   json_str(f, FUNAME[ip->optype]);
   fprintf(f, ",\"rd\":%d,\"rs1\":%d,\"rs2\":%d,\"rs3\":%d,\"imv\":%d}",
           ip->rd, ip->rs1, ip->rs2, ip->rs3, ip->imv);
}

/* Map an Instruction pointer to its dynamic index WITHOUT dereferencing it:
   stale pointers in released slots may be garbage. Returns -1 if unknown. */
static int json_cic_of(Instruction *p)
{
   int ic;
   if (p == NULL) return -1;
   for (ic = 0; ic < IC; ++ic)
      if ((Instruction *)Queue__Read(ic, DYNSTREAM) == p) return ic;
   return -1;
}

void json_open(void)
{
   char *path = getenv("FREESS_JSON");
   int k, n;
   Instruction *ip;

   if (path == NULL || *path == '\0') return;
   JSONOUT = fopen(path, "w");
   if (JSONOUT == NULL) { Display("Cannot write JSON file '%s'", path); return; }

   /* Header line: configuration + static program */
   fprintf(JSONOUT, "{\"type\":\"header\",\"version\":1,\"config\":{");
   fprintf(JSONOUT, "\"lregs\":%d,\"pregs\":%d,\"fw\":%d,\"dw\":%d,\"pw\":%d,\"iw\":%d,\"ww\":%d,\"cw\":%d,"
           "\"wins\":%d,\"robs\":%d,\"lqs\":%d,\"sqs\":%d,\"iterations\":%d,\"start_ck\":%d,\"tomasulo\":%d,"
           "\"afu\":%d,\"alat\":%d,\"mfu\":%d,\"mlat\":%d,\"lfu\":%d,\"llat\":%d,\"sfu\":%d,\"slat\":%d,"
           "\"bfu\":%d,\"blat\":%d,\"unilsu\":%d,\"speculation\":%d,"
           "\"dfu\":%d,\"dlat\":%d,\"mpipe\":%d,\"dpipe\":%d,\"wblat\":%d},",
           AA.lregs, AA.pregs, AA.f_width, AA.d_width, AA.p_width, AA.i_width, AA.w_width, AA.c_width,
           AA.win_size, AA.rob_size, AA.lqsize, AA.sqsize, G.iterations, G.start_ck, G.tomasulo,
           AA.int_fu, AA.a_lat, AA.im_fu, AA.im_lat, AA.l_fu, AA.l_lat, AA.s_fu, AA.s_lat,
           AA.b_fu, AA.b_lat, AA.uni_lsu, AA.speculation,
           AA.id_fu, AA.id_lat, AA.im_pipe, AA.id_pipe, AA.wblat);

   fprintf(JSONOUT, "\"stages\":[");
   for (k = 1; k <= MAX_STAGE; ++k) {
      if (k > 1) fputc(',', JSONOUT);
      fprintf(JSONOUT, "{\"acr\":");  json_str(JSONOUT, STAGE_ACR[k]);
      fprintf(JSONOUT, ",\"name\":"); json_str(JSONOUT, STAGE_NAME[k]);
      fprintf(JSONOUT, ",\"size\":%d}", STAGE_SIZ[k]);
   }
   fprintf(JSONOUT, "],\"fus\":[");
   for (k = 1; k <= MAXFT; ++k) {
      if (k > 1) fputc(',', JSONOUT);
      fprintf(JSONOUT, "{\"name\":"); json_str(JSONOUT, FUNAME[k]);
      fprintf(JSONOUT, ",\"tot\":%d}", FA[k].tot);
   }

   fprintf(JSONOUT, "],\"initregs\":[");
   for (k = 1; k <= AA.lregs; ++k) {
      if (k > 1) fputc(',', JSONOUT);
      fprintf(JSONOUT, "%d", RF[k].vi);
   }

   fprintf(JSONOUT, "],\"program\":[");
   n = Queue__Count(PI);
   for (k = 0; k < n; ++k) {
      ip = (Instruction *)Queue__Read(k, PI);
      if (k > 0) fputc(',', JSONOUT);
      json_instr_static(JSONOUT, ip);
   }
   fprintf(JSONOUT, "]}\n");
   fflush(JSONOUT);
}

void json_close(void)
{
   if (JSONOUT != NULL) {
      fprintf(JSONOUT, "{\"type\":\"end\",\"cycles\":%d,\"instructions\":%d}\n", CK, IC);
      fclose(JSONOUT);
      JSONOUT = NULL;
   }
}

static void json_iw_entry(FILE *f, int k, WindowEntry *e, int issued, unsigned n)
{
   fprintf(f, "{\"slot\":%d,\"issued\":%d,\"op\":", k, issued);
   json_str(f, OPNAME[e->opcode]);
   fprintf(f, ",\"n\":%u", n);
   fprintf(f, ",\"pi\":"); json_int_or_null(f, e->pi);
   fprintf(f, ",\"pj\":"); json_int_or_null(f, e->pj);
   if (e->imv == 2) fprintf(f, ",\"pk\":null,\"immk\":%d", e->pk);
   else { fprintf(f, ",\"pk\":"); json_int_or_null(f, e->pk); }
   if (e->imv == 1) fprintf(f, ",\"pl\":null,\"imm\":%d", e->pl);
   else { fprintf(f, ",\"pl\":"); json_int_or_null(f, e->pl); }
   fprintf(f, ",\"cj\":%d,\"ck\":%d,\"cl\":%d}", e->cj, e->ck, e->cl);
}

void json_dump_cycle(void)
{
   FILE *f = JSONOUT;
   int k, st, j, count, first, ic;
   Instruction *ip;
   char buf[64];

   if (f == NULL) return;

   fprintf(f, "{\"type\":\"cycle\",\"cycle\":%d,\"pc\":%d,\"ic\":%d,\"end\":%d", CK, PC, IC, IsEnd);

   /* Physical register file / register map */
   fprintf(f, ",\"prf\":[");
   for (k = 1; k <= AA.pregs; ++k) {
      if (k > 1) fputc(',', f);
      fprintf(f, "{\"busy\":%d,\"ri\":%d,\"qi\":%d,\"vi\":%d}", RM[k].busy, RM[k].ri, RM[k].qi, RM[k].vi);
   }
   /* Logical (architectural) register file + rename table */
   fprintf(f, "],\"rf\":[");
   for (k = 1; k <= AA.lregs; ++k) {
      if (k > 1) fputc(',', f);
      fprintf(f, "{\"pn\":%d,\"qi\":%d,\"vi\":%d}", RF[k].pn, RF[k].qi, RF[k].vi);
   }

   /* Stage occupancy and stall counters */
   fprintf(f, "],\"stages\":[");
   for (st = 1; st <= MAX_STAGE; ++st) {
      count = 0;
      for (j = 0; j < STAGE_SIZ[st]; ++j) if (STAGE_BUF[st][j].delay > 0) ++count;
      if (st > 1) fputc(',', f);
      fprintf(f, "{\"busy\":%d,\"stalls\":%d}", count, Stall[st]);
   }
   fprintf(f, "],\"fus\":[");
   for (k = 1; k <= MAXFT; ++k) {
      if (k > 1) fputc(',', f);
      fprintf(f, "{\"busy\":%d,\"stalls\":%d,\"units\":[", FA[k].busy2, FA[k].stalls);
      for (j = 1; j <= FA[k].tot; ++j) {
         if (j > 1) fputc(',', f);
         json_int_or_null(f, FA[k].FU[j].busy1 ? json_cic_of(FA[k].FU[j].ip) : -1);
      }
      fprintf(f, "]}");
   }
   fprintf(f, "],\"res\":{\"prf\":{\"busy\":%d,\"stalls\":%d},\"iw\":{\"busy\":%d,\"stalls\":%d},"
              "\"rob\":{\"busy\":%d,\"stalls\":%d,\"head\":%d,\"tail\":%d},"
              "\"lq\":{\"busy\":%d,\"stalls\":%d},\"sq\":{\"busy\":%d,\"stalls\":%d}}",
           PRAllocated, PRStalls, IWAllocated, IWStalls,
           RBAllocated, RBStalls, RBHead, RBTail,
           LQElems, LQStalls, SQElems, SQStalls);

   /* Instruction Window: live entries and entries issued in this cycle.
      Mirrors dump_pipeline(): walk the live instructions and look up their
      window slot (ip->winn), never trust WindowEntry.ip of stale slots. */
   fprintf(f, ",\"iw\":[");
   first = 1;
   for (ic = 0; ic < IC; ++ic) {
      ip = (Instruction *)Queue__Read(ic, DYNSTREAM);
      if (ip == NULL || ip->opcode == NIN || ip->winn < 0) continue;
      k = ip->winn;
      if (IW[k].busy && IW[k].ip == ip) {
         if (!first) fputc(',', f); first = 0;
         json_iw_entry(f, k, &IW[k], 0, ip->CIC);
      } else if (IWB[k].busy) {
         if (!first) fputc(',', f); first = 0;
         json_iw_entry(f, k, &IWB[k], 1, ip->CIC);
      }
   }

   /* Reorder Buffer: busy entries */
   fprintf(f, "],\"rob\":[");
   first = 1;
   for (k = 0; k < AA.rob_size; ++k) {
      if (!RB[k].rbbusy) continue;
      if (!first) fputc(',', f); first = 0;
      fprintf(f, "{\"slot\":%d,\"n\":", k);
      json_int_or_null(f, json_cic_of(RB[k].ip));
      fprintf(f, ",\"pc\":%u,\"ri\":%d,\"piold\":%d,\"st\":%d,\"exc\":%d,\"cplt\":%d}",
              RB[k].PC, RB[k].ri, RB[k].piold, RB[k].st, RB[k].exc, RB[k].cplt);
   }

   /* Dynamic instruction stream */
   fprintf(f, "],\"instr\":[");
   first = 1;
   for (ic = 0; ic < IC; ++ic) {
      ip = (Instruction *)Queue__Read(ic, DYNSTREAM);
      if (ip == NULL || ip->opcode == NIN) continue;
      if (!first) fputc(',', f); first = 0;
      print_lregs_args(ip, buf, "");
      fprintf(f, "{\"n\":%u,\"pc\":%u,\"op\":", ip->CIC, ip->CPC);
      json_str(f, OPNAME[ip->opcode]);
      fprintf(f, ",\"args\":"); json_str(f, buf);
      fprintf(f, ",\"fu\":"); json_str(f, FUNAME[ip->optype]);
      fprintf(f, ",\"t\":[");
      for (st = 1; st <= MAX_STAGE; ++st) {
         if (st > 1) fputc(',', f);
         if (ip->t[st] >= G.start_ck) fprintf(f, "%d", ip->t[st]); else fputs("null", f);
      }
      fprintf(f, "],\"rd\":%d,\"pd\":", ip->rd); json_int_or_null(f, ip->pd);
      fprintf(f, ",\"ps1\":"); json_int_or_null(f, ip->ps1);
      fprintf(f, ",\"ps2\":"); json_int_or_null(f, ip->ps2);
      fprintf(f, ",\"ps3\":"); json_int_or_null(f, ip->ps3);
      fprintf(f, ",\"imv\":%d,\"pold\":", ip->imv); json_int_or_null(f, ip->pold);
      fprintf(f, ",\"robn\":"); json_int_or_null(f, ip->robn);
      if (ip->optype == L_FU || ip->optype == S_FU) {
         int isS = (ip->optype == S_FU);
         int lat = (isS && ip->opcode == STORE2) ? ip->cl : ip->cj;
         int reg = isS ? ((ip->opcode == STORE2) ? ip->ps3 : ip->ps1) : ip->pd;
         fprintf(f, ",\"lsq\":{\"q\":\"%s\",\"inq\":%d,\"efad\":%u,\"reg\":", isS ? "S" : "L", ip->inqueue, ip->efad);
         json_int_or_null(f, reg);
         fprintf(f, ",\"c\":%d}", lat);
      }
      fputc('}', f);
   }

   /* Stall explanations produced during this cycle */
   fprintf(f, "],\"log\":");
   json_str(f, LOGBUF);
   fprintf(f, "}\n");
   fflush(f);
}

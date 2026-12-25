from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.units import cm
s=getSampleStyleSheet()
H=ParagraphStyle('h',parent=s['Heading2'],textColor=colors.HexColor('#1f3a5f'))
B=s['BodyText']; B.leading=14
out=[]
def h(t): out.append(Paragraph(t,H))
def p(t): out.append(Paragraph(t,B)); out.append(Spacer(1,4))
def ul(items):
    for i in items: out.append(Paragraph('&bull; '+i,B))
    out.append(Spacer(1,6))
def tbl(rows,w):
    t=Table(rows,colWidths=w)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),0.5,colors.grey),('BACKGROUND',(0,0),(-1,0),colors.HexColor('#dfe8f3')),('VALIGN',(0,0),(-1,-1),'TOP'),('FONTSIZE',(0,0),(-1,-1),9)]))
    out.append(t); out.append(Spacer(1,8))
P=lambda t:Paragraph(t,B)
out.append(Paragraph('ISFCRcoin Lab Manual',s['Title']))
out.append(Paragraph('Experiment: Consensus Mechanisms, Forks and On-chain Governance on a Live Classroom Blockchain',s['Heading3']))
tbl([['Name',''],['USN / Roll No.',''],['Section / Batch',''],['Date',''],['Wallet address (first 12 chars)',''],['Instructor signature','']],[6*cm,10*cm])
h('1. Aim')
p('To observe, measure and compare how different consensus mechanisms (Proof of Work, Proof of Stake, VRF lottery and others) produce blocks on a shared network, and to study what happens to the chain when the consensus rules are changed by an on-chain governance vote, including temporary forks, reorganisations and hard forks.')
h('2. Learning outcomes')
ul(['Explain how a block is built, hashed, signed and validated.','Measure block time, difficulty and reward share under each consensus mode.','Explain fork choice (heaviest chain) and observe a reorg returning transactions to the mempool.','Explain how a governance proposal schedules a rule change at a future height.','Distinguish a soft rules switch from a hard fork caused by nodes running old rules.'])
h('3. Requirements')
ul(['Instructor laptop running the ISFCRcoin seed node (Node.js 22+).','Every student: a phone or laptop with a modern browser, on the same Wi-Fi as the seed node, and the username given by the instructor.','Projector showing the Projector view.','This sheet (printed or digital) for observations.'])
h('4. Background theory')
p('<b>Blocks and hashes.</b> Each block header holds the parent hash, height, timestamp, consensus mode, a Merkle-style hash of its transactions, and the producer\'s public key. SHA-256 links blocks; Ed25519 signatures prove who made a transaction or block.')
p('<b>Account model.</b> Balances and stakes are stored per address. Applying a block produces a new state; an invalid transaction makes the whole block invalid.')
p('<b>Fork choice.</b> Nodes keep a tree of blocks and follow the branch with the greatest cumulative weight. When a heavier branch appears, the node switches (a reorg) and transactions from dropped blocks go back to the mempool.')
p('<b>Governance.</b> A ProposeConsensus transaction schedules a new mode at an activation height. The instructor\'s proposal passes immediately; otherwise stake-and-balance weighted votes must reach half of the class\'s coins (bots, faucet and instructor are not counted). Every block is validated by the rules for its own height, so the history before the switch stays valid.')
tbl([['Mode','Who makes the next block','What to watch'],
 [P('Global PoW'),P('Whoever first finds a hash below the shared target'),P('Fast devices win more; block time drifts with hash power')],
 [P('Dynamic PoW'),P('The same race, with difficulty scaled to each miner\'s measured speed'),P('A phone wins about as often as a laptop')],
 [P('Proof of Stake'),P('Stake-weighted selection; double-signing is penalised'),P('Rewards follow stake, not device speed')],
 [P('VRF Lottery'),P('Verifiable random draw per slot'),P('Fair, unpredictable leader; anyone can verify the draw')],
 [P('Proof of Knowledge / Quiz-to-Vote'),P('Correct answers earn block rights or votes'),P('Merit-based but Sybil-prone')],
 [P('Proof of Presence / Peer Vouching'),P('Physical check-in or vouches from peers'),P('Identity replaces resources')],
 [P('Simulated PoET'),P('Random wait timer; shortest wait wins'),P('Depends on trusting the timer')]],[4*cm,6*cm,6*cm])
out.append(PageBreak())
h('5. Procedure')
p('<b>Part A – Setup (instructor, 5 min)</b>')
ul(['In the project folder, run <font face="Courier">npm start</font>. Note the LAN address printed (e.g. http://192.168.x.x:8080). The first time, also note the instructor password.','Open <font face="Courier">/#/admin</font> on the laptop, sign in, and read the Ready for class card.','Paste the students, one username per line. Each first password is the same as the username.','Open <font face="Courier">/#/projector</font> on the projector and press Show join code.','Bots are already mining and sending payments, so the chain is moving before anyone joins.'])
p('<b>Part B – Join and get coins (students, 5 min)</b>')
ul(['Scan the code on the projector and sign in with your username and password. A wallet key is made in your browser; it never leaves your device. Use the same browser for the whole lab.','Open your account (your initials, top left), change your password, and copy the first 12 characters of your address into the table on page 1.','Your first 100 coins arrive with the next block. Record your balance: ________','In Wallet, pick a classmate, send a small amount, and watch it go from Signed to Waiting to In block. Block height it landed in: ________'])
p('<b>Part C – Global PoW (10 min)</b>')
ul(['On the Mine tab, press the big button to start mining. Leave it running for 5 minutes.','Record blocks you found, total blocks in that period, and average block time from the projector.','Ask a laptop user and a phone user to compare hash rates.'])
p('<b>Part D – Switch consensus by governance (10 min per mode)</b>')
ul(['Instructor proposes Dynamic PoW from the admin page, which starts 3 blocks later. Note the activation height: ________','Watch the banner count down. At the activation height, observe the header mode change on the projector.','Repeat for Proof of Stake (stake some coins first), then VRF Lottery. Fill Table 1 for each mode.','A student proposes a mode under Learn &gt; Change the rules, and the class votes. The projector shows the count. Record whether yes reached half of the class coins (bots do not count): ________'])
p('<b>Part E – Temporary fork and reorg (10 min)</b>')
ul(['During PoW, two miners may find blocks at the same height. Watch the projector feed and the chain strip: two tips appear, one gets heavier, the other is dropped. Learn > How it works inside steps through the same scenes.','Note any transaction that was returned to the mempool and re-included later.'])
p('<b>Part F – Hard fork (instructor demo, 10 min)</b>')
ul(['Start a second node with <font face="Courier">OLD_RULES=1</font> (ignores governance).','Schedule a consensus switch. After activation, the old-rules node rejects new-mode blocks and continues its own chain.','Compare heights and tip hashes of both nodes. Record them in Table 2.'])
h('6. Observations')
p('<b>Table 1 – Mode comparison</b>')
tbl([['Mode','Blocks in 5 min','Avg block time (s)','Blocks I made','Top producer share %','Remarks']]+[[m,'','','','',''] for m in ['Global PoW','Dynamic PoW','PoS','VRF Lottery','Other: ______']],[3*cm,2.4*cm,2.6*cm,2.2*cm,2.8*cm,3*cm])
p('<b>Table 2 – Fork events</b>')
tbl([['Event','Height','Tip hash (first 8)','Blocks dropped','Txs returned to mempool']]+[['','','','','']]*3,[3.5*cm,2*cm,3.5*cm,3*cm,4*cm])
out.append(PageBreak())
h('7. Analysis questions')
for i,q in enumerate(['Why did faster devices dominate under Global PoW, and how did Dynamic PoW change who won?','Under PoS, what decided who earned rewards? Is this fairer or less fair than PoW? Justify.','Why is the VRF output verifiable by everyone yet unpredictable beforehand?','Explain why blocks made before a consensus switch stay valid after it.','In Part E, why did the node abandon a branch it had already accepted? What happens to its transactions?','In Part F, why could the two nodes never agree again without one changing its rules? Give one real-world example (e.g. Ethereum/ETC, Bitcoin/BCH).','Which mode would you pick for a 100-student classroom and why? Which would you pick for a public cryptocurrency?'],1):
    p(f'<b>Q{i}.</b> {q}'); out.append(Spacer(1,40))
h('8. Why this matters (research view)')
p('Consensus research normally relies on simulators or small testbeds. This lab runs many mechanisms on one codebase with real, heterogeneous devices (phones and laptops), real network latency and real human behaviour, and switches between them on a live chain. That makes it possible to compare fairness, block-time stability, fork rate and governance participation under identical conditions, and to study rule upgrades and hard forks, which are among the riskiest events for production blockchains. Logged data from sessions can support questions such as: how quickly does difficulty adjustment converge, how concentrated are rewards per mode, and how do people vote when their own stake is affected.')
h('9. Result')
p('Write your conclusion in 4–6 lines comparing the modes you observed and what you learned about forks and governance.'); out.append(Spacer(1,90))
h('10. Submission checklist')
ul(['Page 1 details filled and signed.','Tables 1 and 2 complete.','All analysis questions answered.','Screenshot of your wallet activity and one of the How it works inside fork scene attached.'])
SimpleDocTemplate(str(Path(__file__).with_name('ISFCRcoin_Lab_Manual.pdf')),pagesize=A4,topMargin=1.6*cm,bottomMargin=1.6*cm,title='ISFCRcoin Lab Manual').build(out)

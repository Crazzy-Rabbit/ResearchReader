"""Synthetic input only. No local library or external services."""
import unittest
from unittest.mock import patch
from reader.pdf import companion as cp

box=[.1,.2,.6,.25]


def index(*pages,supplement=False):
    return cp.anchors([[(t,box) for t in p.splitlines()] for p in pages],supplement)


class TestCompanion(unittest.TestCase):
    def test_two_way(self):
        left=index('See Theorem 1 and Eq. (S2) in Appendix B.', 'See Fig. S3 and Supplementary Note 2.')
        right=index('Proof of Theorem 1. Details.\nAppendix B. Analysis\nY = X + Z    (S2)',
                    'Supplementary Figure 3. Results\nSupplementary Note 2. Model',supplement=True)
        pairs={p['key']:p for p in cp.related(left,right)}
        self.assertEqual(set(pairs),{'Theorem1','ES2','AB','F3','N2'})
        self.assertEqual(pairs['Theorem1']['right'][0]['role'],'proof')
        self.assertEqual(pairs['ES2']['left'][0]['page'],1)
        self.assertEqual(pairs['F3']['right'][0]['page'],2)
        self.assertEqual(pairs['N2']['right'][0]['rect'],box)

    def test_no_pair(self):
        left=index('See Fig. 3, Equation 1 and Theorem 2.')
        right=index('Figure 3. Data\nA = B   (S1)\nSee Theorem 2.',supplement=True)
        self.assertFalse(cp.related(left,right))

    def test_manual_anchors_take_priority(self):
        rows=[dict(digest='a',page=n,quote=f'β is coefficient {n}',rects=[box],symbol='β') for n in (2,8)]
        rows.append(dict(digest='b',page=1,quote='β represents a variable',rects=[box],symbol='β'))
        with patch.object(cp.lens,'lookup',side_effect=AssertionError):
            self.assertEqual(cp.hint(rows,{'a':None},'β','a',6)['page'],8)
            self.assertEqual(cp.hint(rows,{'a':None},'β','b',2)['digest'],'b')
            self.assertIsNone(cp.hint(rows,{},'Β','a',5))

    def test_candidate(self):
        hits=[dict(page=3,rect=box,word='LD',before='Linkage disequilibrium (',after=') is measured.',tag='括号释义')]
        with patch.object(cp.lens,'lookup',return_value=hits):
            x=cp.hint([],{'a':None},'LD','a',1)
            self.assertFalse(x['confirmed'])
            self.assertEqual(x['text'],'Linkage disequilibrium (LD) is measured.')
            self.assertEqual(x['page'],3)

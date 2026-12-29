"""Scene storage keeps locations, never annotations or notebook content."""
import json
from unittest import TestCase
from reader.workspace import scenes


class SupplementTabs(TestCase):
    def test_scene_roundtrip(self):
        files=[dict(digest=c*64,page=i+1,zoom=1.25,dy=.125,dx=.01,prefs={'columnMode':'auto','columnSide':2},note='ignored')
               for i,c in enumerate('abc')]
        t=dict(mode='supp',id=8,sources=[files[0],files[2]],supplements=files[1:]+[files[1]])
        item=json.loads(scenes.layout(dict(tabs=[t],current='supp:8')))['tabs'][0]
        self.assertEqual(len(item['sources']),2)
        self.assertEqual(item['sources'][-1],item['supplements'][-1])
        self.assertEqual([pos['page'] for pos in item['supplements']],[2,3])
        self.assertEqual(item['supplements'][0]['prefs'],files[1]['prefs'])
        self.assertNotIn('note',item['supplements'][0])
        self.assertNotIn('supplements',scenes.tab(dict(mode='supp',id=8)))
        self.assertNotIn('supplements',scenes.tab(dict(t,mode='single')))

    def test_invalid_values(self):
        for bad in [dict(digest='abc',page=2),dict(digest='a'*64,page=-2),dict(digest='a'*64,page=1,zoom=float('nan'))]:
            t=dict(mode='supp',id=8,supplements=[bad])
            with self.assertRaises(ValueError):scenes.layout(dict(tabs=[t]))

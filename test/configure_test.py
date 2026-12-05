import unittest,tempfile,shutil,subprocess,sys,os
from pathlib import Path
SOURCE=Path(__file__).resolve().parents[1]/'cloud'/'configure.py'
class ConfigureTests(unittest.TestCase):
 def run_config(self, directory, ip='8.8.8.8', domain='cam.example.com'):
  return subprocess.run([sys.executable,str(directory/'configure.py')],input=domain+'\nturn.example.com\n'+ip+'\n',text=True,capture_output=True)
 def test_secrets_private_and_no_overwrite(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d);shutil.copy(SOURCE,p/'configure.py');r=self.run_config(p);self.assertEqual(r.returncode,0,r.stderr)
   env=(p/'.env').read_text();values=dict(line.split('=',1) for line in env.splitlines())
   self.assertEqual(values['CAM_DOMAIN'],'cam.example.com');self.assertEqual(len(values['TURN_SECRET']),64)
   mesa=(p/'mesa-cloud.env').read_text();self.assertIn('ANDROMEDA_TURN_SECRET='+values['TURN_SECRET'],mesa)
   self.assertEqual(len(values['DISTRIBUIDOR_TOKEN']),64);self.assertNotEqual(values['DISTRIBUIDOR_TOKEN'],values['TURN_SECRET'])
   self.assertIn('ANDROMEDA_DISTRIBUIDOR_URL=wss://cam.example.com/distribuir',mesa);self.assertIn('ANDROMEDA_DISTRIBUIDOR_TOKEN='+values['DISTRIBUIDOR_TOKEN'],mesa)
   for name in ['.env','mesa-cloud.env']:self.assertEqual(os.stat(p/name).st_mode & 0o777,0o600)
   self.assertNotEqual(self.run_config(p).returncode,0);self.assertEqual((p/'.env').read_text(),env)
 def test_reject_private_ip_and_bad_domain(self):
  for args in [{'ip':'192.168.0.10'},{'domain':'https://x.com/'}]:
   with tempfile.TemporaryDirectory() as d:
    p=Path(d);shutil.copy(SOURCE,p/'configure.py');self.assertNotEqual(self.run_config(p,**args).returncode,0);self.assertFalse((p/'.env').exists())
if __name__=='__main__':unittest.main()

# Inspect only the setup processes started here. Stop at the optional association page.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\package.json') | ConvertFrom-Json).version
$setup = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\release\Inky-Setup-$version-x64.exe")).Path
if (-not ('InkySetupTest' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public class InkySetupTest {
    public delegate bool OnWindow(IntPtr hwnd, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(OnWindow cb, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, OnWindow cb, IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int count);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int msg, int wp, StringBuilder lp);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h,int msg,int wp,IntPtr lp);
    public IntPtr handle;
    public string kind, text;
    public int id;
    public static List<InkySetupTest> Controls(int pid) {
        var found=new List<InkySetupTest>();
        EnumWindows((parent,p)=>{
            int owner;
            GetWindowThreadProcessId(parent,out owner);
            if(owner==pid) EnumChildWindows(parent,(h,unused)=>{
                var cls=new StringBuilder(128);
                var name=new StringBuilder(1024);
                GetClassName(h,cls,128);
                SendMessage(h,13,1024,name);
                found.Add(new InkySetupTest{handle=h,kind=cls.ToString(),text=name.ToString(),id=GetDlgCtrlID(h)});
                return true;
            }, IntPtr.Zero);
            return true;
        },IntPtr.Zero);
        return found;
    }
    public string Option(int index){
        var s=new StringBuilder(256);
        SendMessage(handle,0x148,index,s);
        return s.ToString();
    }
    public void Select(int index){SendMessage(handle,0x14e,index,null);}
    public void Click(){PostMessage(handle,0xf5,0,IntPtr.Zero);}
    public bool Checked(){return SendMessage(handle,0xf0,0,null)!=IntPtr.Zero;}
}
'@
}
function Get-InkyWizardControls($process, $pattern){
    for ($i=0; $i -lt 120; $i++){
        if ($process.HasExited){throw 'Setup closed too early'}
        $controls = [InkySetupTest]::Controls($process.Id)
        if ($pattern -eq 'confirm-exit') {
            if ($controls.id -contains 6) {return $controls}
        } elseif ($pattern -eq 'ComboBox') {
            $picker = $controls | Where-Object kind -EQ ComboBox | Select-Object -First 1
            if ($picker -and ($controls.text -match '选择安装语言 / Choose a language') -and $picker.Option(0) -and $picker.Option(1)){return $controls}
        } elseif ($controls.kind -contains $pattern -or ($controls.text -match $pattern)){return $controls}
        Start-Sleep -Milliseconds 100
    }
    $summary = ($controls | ForEach-Object {"$($_.kind)=$($_.text)"}) -join ' '
    throw "Missing $pattern in wizard. $summary"
}
foreach($index in @(0,1)){
    $process = Start-Process -FilePath $setup -WindowStyle Hidden -PassThru
    try{
        $controls=Get-InkyWizardControls $process 'ComboBox'
        $select=$controls | Where-Object kind -EQ ComboBox | Select-Object -First 1
        $options=@($select.Option(0),$select.Option(1))
        if (!($options -match 'English') -or !($options -match '中文|Chinese')) {throw "Unexpected languages $options"}
        if (!($controls.text -match '选择安装语言 / Choose a language')){throw 'Missing bilingual prompt'}
        $select.Select($index)
        ($controls | Where-Object id -EQ 1 | Select-Object -First 1).Click()
        $title=if ($options[$index] -match 'English'){'Welcome to Inky'}else{'欢迎安装 Inky'}
        $welcome=Get-InkyWizardControls $process $title
        Write-Output "PASS $($options[$index]) wizard prompt and $title"
        ($welcome | Where-Object id -EQ 1 | Select-Object -First 1).Click()
        $label=if ($options[$index] -match 'English'){'Open with'}else{'打开方式'}
        $choices=Get-InkyWizardControls $process '\.markdown'
        $check=$choices | Where-Object { $_.kind -eq 'Button' -and $_.text -match $label -and $_.text -match '\.md.*\.markdown' } | Select-Object -First 1
        if (!$check -or $check.Checked()){throw 'Missing optional, initially unchecked Markdown association'}
        Write-Output "PASS $label initially off"
        ($choices | Where-Object id -EQ 2 | Select-Object -First 1).Click()
        $confirm=Get-InkyWizardControls $process 'confirm-exit'
        $yes=$confirm | Where-Object id -EQ 6 | Select-Object -First 1
        if($yes){$yes.Click()}
        if (!$process.WaitForExit(3500)){throw 'Wizard failed to close'}
    }finally{
        if(!$process.HasExited -and $process.Path -eq $setup){$process.Kill();$process.WaitForExit()}
    }
}

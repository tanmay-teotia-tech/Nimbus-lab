module.exports = Object.freeze({
  hosts: 4, physicalCores: 16, ramGB: 32, cpuOvercommit: 1.5,
  defaultPolicy: 'best-fit', cpuRate: 3, ramRate: 0.5,
  wattsOn: 120, wattsOff: 10, maxName: 60,
  images: [
    {id:'ubuntu',name:'Ubuntu 24.04 LTS',family:'Linux'},
    {id:'debian',name:'Debian 12',family:'Linux'},
    {id:'rocky',name:'Rocky Linux 9',family:'Linux'},
    {id:'windows',name:'Windows Server 2022',family:'Windows'}
  ]
});

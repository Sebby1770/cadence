import { describe, expect, it } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import type { Shift } from '@/data/types'
import { capacity, capacityIssue, clockSnapshot, siteDay, staleCapacity, windowIssue } from './capacity'

const loc = DEMO_REFERENCE.locations[0]
const date = '2030-04-02'
const now = new Date(2030,3,1,14)
const shift: Shift = {
  id:'one',date,locationId:loc.id,positionId:'p-lead',departmentId:'d-mgmt',requiredSkills:[],
  employeeId:'a',status:'published',start:60,end:120,
}
const overnight = { ...shift,id:'night',date:'2030-04-01',start:1280,end:1500 }
const plan = { date,locationId:loc.id,start:0,end:240,target:2 }
const other = { ...shift,id:'other',locationId:'elsewhere',employeeId:'b' }

describe('city view',() => {
  it('includes a prior overnight booking until its precise end and attributes its cost only once',() => {
    const site = siteDay(loc,date,[shift,overnight,other,{...overnight,end:1440}],true)
    expect(site.at(59).assigned).toEqual([overnight])
    expect(site.at(60).assigned).toEqual([shift])
    expect(site.at(120).assigned).toEqual([])
    expect(site.roster).toHaveLength(2)
    expect(site.cost).toEqual(siteDay(loc,date,[shift],true).cost)
    expect(site.cost).toBeGreaterThan(0)
  })

  it('counts people once, keeps pickups unfilled and hides drafts in employee view',() => {
    const shifts = [shift,{...shift,id:'duplicate'},other,{...shift,status:'draft' as const,id:'d'},
      {...shift,status:'pending' as const,id:'p',employeeId:'p'}]
    const site = siteDay(loc,date,shifts,false)
    expect(site.hourly[1].assigned).toHaveLength(1)
    expect(site.hourly[1].gaps).toHaveLength(1)
    expect(site.drafts).toHaveLength(0)
    expect(siteDay(loc,date,shifts,true).drafts).toHaveLength(1)
  })

  it('distinguishes working from breaks at the selected instant and excludes other locations',() => {
    const entry = { id:'t',version:1,employeeId:'a',locationId:loc.id,start:10,end:100,breaks:[{start:20,end:40}] }
    const snapshot = (at:number) => clockSnapshot([entry,{...entry,locationId:'elsewhere'}],loc.id,at)
    expect(snapshot(10).working).toEqual([entry])
    expect(snapshot(20)).toEqual({ working:[],paused:[entry] })
    expect(snapshot(40).working).toEqual([entry])
    expect(snapshot(100).working).toEqual([])
  })
})

describe('capacity drafts',() => {
  it('joins adjacent gaps by depth and preserves existing open work',() => {
    const rows: Shift[] = [overnight,shift,other,
      {...shift,id:'o',status:'open',employeeId:null,start:120,end:150},
      {...shift,id:'d',status:'draft',start:165,end:190},
      {...shift,id:'p',status:'pending',start:190,end:200}]
    expect(capacity(rows,plan)).toMatchObject({ shortage:360,existing:65,added:280,skipped:15,
      drafts:[{start:0,end:240},{start:200,end:240}] })
  })

  it('preserves person-minutes and does not recreate saved shifts across changing targets',() => {
    const roster = [overnight,shift,{...shift,id:'two',employeeId:'b',start:42,end:168}]
    for (let target=1;target<=12;target++) {
      const input = {...plan,target}
      const result = capacity(roster,input)
      expect(result.added+result.existing+result.skipped).toEqual(result.shortage)
      const drafts = result.drafts.map((d,i) => ({...shift,...d,id:'d'+i,status:'draft' as const,employeeId:null}))
      expect(capacity([...roster,...drafts],input).drafts).toEqual([])
    }
  })

  it('rejects changed gaps, invalid targets, unsupported windows and past starts',() => {
    const ready = {...plan,positionId:'p-lead',rate:28,drafts:capacity([],plan).drafts}
    expect(capacityIssue(ready,[],now)).toBeNull()
    expect(capacityIssue(ready,[shift],now)).toBe(staleCapacity)
    for (const change of [{date:'2030-04-31'},{target:13},{target:0},{target:1.2},{end:29},{end:721},{start:-30},{date:'2030-04-01'}])
      expect(windowIssue({...plan,...change},now)).toBeTruthy()
  })
})
